import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'node:crypto';
import Stripe from 'stripe';
import { PrismaService } from '../prisma/prisma.service';

type Buyer = { id: string; email: string };
type RazorpayOrder = { id: string };
type RazorpayPayment = {
  order_id: string;
  status: string;
  amount: number;
  currency: string;
};

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  getOptions(currency?: string) {
    const normalizedCurrency = (currency || 'USD').toUpperCase();
    const stripe = Boolean(
      this.config.get<string>('STRIPE_SECRET_KEY') &&
        this.config.get<string>('STRIPE_WEBHOOK_SECRET'),
    );
    return {
      razorpay: Boolean(
        this.config.get<string>('RAZORPAY_KEY_ID') &&
          this.config.get<string>('RAZORPAY_KEY_SECRET') &&
          this.config.get<string>('RAZORPAY_WEBHOOK_SECRET'),
      ),
      stripe,
      stripeUpi: stripe && normalizedCurrency === 'INR',
      razorpayKeyId: this.config.get<string>('RAZORPAY_KEY_ID') || null,
    };
  }

  async createRazorpayOrder(buyer: Buyer, bookId: string) {
    const keyId = this.config.get<string>('RAZORPAY_KEY_ID');
    const keySecret = this.config.get<string>('RAZORPAY_KEY_SECRET');
    if (!keyId || !keySecret) {
      throw new ServiceUnavailableException('Razorpay is not configured.');
    }

    if (!this.config.get<string>('RAZORPAY_WEBHOOK_SECRET')) {
      throw new ServiceUnavailableException('Razorpay webhook is not configured.');
    }
    const book = await this.getPurchasableBook(bookId);
    const pending = await this.assertNotPurchased(buyer.id, bookId);
    if (pending) {
      if (pending.provider !== 'RAZORPAY' || !pending.providerOrderId) {
        throw new ConflictException('Another checkout for this ebook is already in progress.');
      }
      return {
        id: pending.providerOrderId,
        paymentOrderId: pending.id,
        amount: pending.amountCents,
        currency: pending.currency,
        keyId,
        bookTitle: book.title,
      };
    }
    const order = await this.createPendingOrder(buyer.id, bookId, 'RAZORPAY', book.priceCents, book.currency);

    try {
      const response = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: book.priceCents,
          currency: book.currency,
          receipt: order.id,
          payment_capture: 1,
        }),
      });
      const result = (await response.json()) as RazorpayOrder & {
        error?: { description?: string };
      };
      if (!response.ok || !result.id) {
        throw new ServiceUnavailableException(
          result.error?.description || 'Razorpay could not create an order.',
        );
      }
      await this.prisma.paymentOrder.update({
        where: { id: order.id },
        data: { providerOrderId: result.id },
      });
      return {
        id: result.id,
        paymentOrderId: order.id,
        amount: book.priceCents,
        currency: book.currency,
        keyId,
        bookTitle: book.title,
      };
    } catch (error) {
      await this.prisma.paymentOrder.update({
        where: { id: order.id },
        data: { status: 'FAILED' },
      });
      throw error;
    }
  }

  async verifyRazorpayPayment(
    userId: string,
    input: { orderId: string; paymentId: string; signature: string },
  ) {
    const keySecret = this.config.get<string>('RAZORPAY_KEY_SECRET');
    if (!keySecret) {
      throw new ServiceUnavailableException('Razorpay is not configured.');
    }
    const keyId = this.config.get<string>('RAZORPAY_KEY_ID');
    if (!keyId) throw new ServiceUnavailableException('Razorpay is not configured.');
    const order = await this.prisma.paymentOrder.findFirst({
      where: {
        providerOrderId: input.orderId,
        provider: 'RAZORPAY',
        userId,
      },
    });
    if (!order) throw new NotFoundException('Payment order not found.');

    const expected = createHmac('sha256', keySecret)
      .update(`${input.orderId}|${input.paymentId}`)
      .digest();
    const supplied = Buffer.from(input.signature, 'hex');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new UnauthorizedException('Invalid Razorpay payment signature.');
    }

    const response = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(input.paymentId)}`,
      {
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
        },
      },
    );
    const payment = (await response.json()) as RazorpayPayment & {
      error?: { description?: string };
    };
    if (!response.ok) {
      throw new ServiceUnavailableException(
        payment.error?.description || 'Could not verify the Razorpay payment.',
      );
    }
    if (
      payment.order_id !== input.orderId ||
      payment.status !== 'captured' ||
      payment.amount !== order.amountCents ||
      payment.currency !== order.currency
    ) {
      throw new BadRequestException('The Razorpay payment has not been captured.');
    }
    return this.fulfillOrder(order.id, input.paymentId);
  }

  async createStripeSession(buyer: Buyer, bookId: string) {
    const stripe = this.getStripe();
    if (!this.config.get<string>('STRIPE_WEBHOOK_SECRET')) {
      throw new ServiceUnavailableException('Stripe webhook is not configured.');
    }
    const book = await this.getPurchasableBook(bookId);
    const pending = await this.assertNotPurchased(buyer.id, bookId);
    if (pending) {
      if (pending.provider !== 'STRIPE' || !pending.providerOrderId) {
        throw new ConflictException('Another checkout for this ebook is already in progress.');
      }
      const session = await stripe.checkout.sessions.retrieve(pending.providerOrderId);
      if (session.status === 'open' && session.url) return { url: session.url };
      if (session.status !== 'expired') {
        throw new ConflictException('This payment is still processing. Please wait for confirmation.');
      }
      await this.prisma.paymentOrder.update({
        where: { id: pending.id },
        data: { status: 'FAILED' },
      });
    }
    const order = await this.createPendingOrder(buyer.id, bookId, 'STRIPE', book.priceCents, book.currency);

    try {
      const webBaseUrl = (
        this.config.get<string>('WEB_BASE_URL') || 'http://localhost:5173'
      ).replace(/\/+$/, '');
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
        customer_email: buyer.email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: book.currency.toLowerCase(),
              unit_amount: book.priceCents,
              product_data: { name: book.title },
            },
          },
        ],
        metadata: { paymentOrderId: order.id, userId: buyer.id },
        success_url: `${webBaseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${webBaseUrl}/book/${book.id}?checkout=cancelled`,
      });
      if (!session.url) {
        throw new ServiceUnavailableException('Stripe did not return a checkout URL.');
      }
      await this.prisma.paymentOrder.update({
        where: { id: order.id },
        data: { providerOrderId: session.id },
      });
      return { url: session.url };
    } catch (error) {
      await this.prisma.paymentOrder.update({
        where: { id: order.id },
        data: { status: 'FAILED' },
      });
      throw error;
    }
  }

  async verifyStripeSession(userId: string, sessionId: string) {
    const stripe = this.getStripe();
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const orderId = session.metadata?.paymentOrderId;
    if (!orderId || session.metadata?.userId !== userId) {
      throw new UnauthorizedException('This checkout session does not belong to you.');
    }
    const order = await this.prisma.paymentOrder.findFirst({
      where: {
        id: orderId,
        providerOrderId: session.id,
        provider: 'STRIPE',
        userId,
      },
    });
    if (!order) throw new NotFoundException('Payment order not found.');
    if (session.payment_status !== 'paid') {
      return { paid: false, pending: true };
    }
    return this.fulfillOrder(order.id, session.payment_intent?.toString() || session.id);
  }

  async handleStripeWebhook(rawBody: Buffer, signature?: string) {
    const webhookSecret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');
    if (!webhookSecret) {
      throw new ServiceUnavailableException('Stripe webhook is not configured.');
    }
    if (!Buffer.isBuffer(rawBody) || !signature) {
      throw new BadRequestException('Invalid Stripe webhook request.');
    }
    const stripe = this.getStripe();
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    } catch {
      throw new UnauthorizedException('Invalid Stripe webhook signature.');
    }

    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    ) {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status === 'paid' && session.metadata?.paymentOrderId) {
        await this.fulfillOrder(
          session.metadata.paymentOrderId,
          session.payment_intent?.toString() || session.id,
        );
      }
    }
    return { received: true };
  }

  async handleRazorpayWebhook(rawBody: Buffer, signature?: string) {
    const webhookSecret = this.config.get<string>('RAZORPAY_WEBHOOK_SECRET');
    if (!webhookSecret) {
      throw new ServiceUnavailableException('Razorpay webhook is not configured.');
    }
    if (!Buffer.isBuffer(rawBody) || !signature) {
      throw new BadRequestException('Invalid Razorpay webhook request.');
    }
    const expected = createHmac('sha256', webhookSecret).update(rawBody).digest();
    const supplied = Buffer.from(signature, 'hex');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new UnauthorizedException('Invalid Razorpay webhook signature.');
    }

    let event: {
      event?: string;
      payload?: { payment?: { entity?: RazorpayPayment & { id: string } } };
    };
    try {
      event = JSON.parse(rawBody.toString('utf8')) as typeof event;
    } catch {
      throw new BadRequestException('Invalid Razorpay webhook payload.');
    }
    if (event.event === 'payment.captured') {
      const payment = event.payload?.payment?.entity;
      if (!payment?.id || !payment.order_id || payment.status !== 'captured') {
        throw new BadRequestException('Razorpay webhook is missing captured payment details.');
      }
      const order = await this.prisma.paymentOrder.findFirst({
        where: { providerOrderId: payment.order_id, provider: 'RAZORPAY' },
      });
      if (!order) throw new NotFoundException('Payment order not found.');
      if (payment.amount !== order.amountCents || payment.currency !== order.currency) {
        throw new BadRequestException('Razorpay payment amount does not match the order.');
      }
      await this.fulfillOrder(order.id, payment.id);
    }
    return { received: true };
  }

  private async getPurchasableBook(bookId: string) {
    const book = await this.prisma.book.findUnique({
      where: { id: bookId },
      include: { files: { select: { format: true } } },
    });
    if (!book || !book.files.some((file) => ['PDF', 'EPUB'].includes(file.format))) {
      throw new NotFoundException('The uploaded book is not available for purchase.');
    }
    if (!Number.isInteger(book.priceCents) || book.priceCents <= 0) {
      throw new BadRequestException('This book does not have a valid purchase price.');
    }
    if (!['USD', 'INR'].includes(book.currency)) {
      throw new BadRequestException('This book uses an unsupported payment currency.');
    }
    return book;
  }

  private async assertNotPurchased(userId: string, bookId: string) {
    const [libraryItem, pendingOrder] = await Promise.all([
      this.prisma.libraryItem.findUnique({
        where: { userId_bookId: { userId, bookId } },
        select: { id: true },
      }),
      this.prisma.paymentOrder.findFirst({
        where: {
          userId,
          bookId,
          status: 'PENDING',
        },
        select: {
          id: true,
          provider: true,
          providerOrderId: true,
          amountCents: true,
          currency: true,
        },
      }),
    ]);
    if (libraryItem) {
      throw new ConflictException('This ebook is already in your library.');
    }
    return pendingOrder;
  }

  private async createPendingOrder(
    userId: string,
    bookId: string,
    provider: string,
    amountCents: number,
    currency: string,
  ) {
    try {
      return await this.prisma.paymentOrder.create({
        data: { userId, bookId, provider, amountCents, currency },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A checkout for this ebook is already in progress.');
      }
      throw error;
    }
  }

  private getStripe() {
    const key = this.config.get<string>('STRIPE_SECRET_KEY');
    if (!key) throw new ServiceUnavailableException('Stripe is not configured.');
    return new Stripe(key);
  }

  private async fulfillOrder(orderId: string, providerPaymentId: string) {
    return this.prisma.$transaction(async (transaction: Prisma.TransactionClient) => {
      const order = await transaction.paymentOrder.findUnique({
        where: { id: orderId },
        select: { id: true, userId: true, bookId: true, status: true },
      });
      if (!order) throw new NotFoundException('Payment order not found.');
      if (order.status !== 'PAID') {
        await transaction.paymentOrder.update({
          where: { id: order.id },
          data: { status: 'PAID', providerPaymentId, paidAt: new Date() },
        });
      }
      await transaction.libraryItem.upsert({
        where: { userId_bookId: { userId: order.userId, bookId: order.bookId } },
        update: {},
        create: { userId: order.userId, bookId: order.bookId },
      });
      return { paid: true, bookId: order.bookId };
    });
  }
}
