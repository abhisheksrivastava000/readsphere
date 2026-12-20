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
import {
  RENTAL_DAYS,
  SUBSCRIPTION_PLANS,
  estimateWordCount,
  rentalQuoteCents,
  type SubscriptionPlanId,
} from './pricing';

type Buyer = { id: string; email: string };
type CheckoutKind = 'EBOOK' | 'RENT_EBOOK' | 'RENT_AUDIO' | 'AUDIOBOOK' | 'SUBSCRIPTION';
export type CheckoutInput = {
  bookId?: string;
  kind?: CheckoutKind;
  days?: number;
  plan?: SubscriptionPlanId;
};
type RazorpayOrder = { id: string };
type RazorpayPayment = {
  order_id: string;
  status: string;
  amount: number;
  currency: string;
};
type CheckoutTarget = {
  kind: CheckoutKind;
  bookId: string | null;
  bookTitle: string;
  amountCents: number;
  currency: string;
  days: number | null;
  plan: SubscriptionPlanId | null;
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
          this.config.get<string>('RAZORPAY_KEY_SECRET'),
      ),
      stripe,
      stripeUpi: stripe && normalizedCurrency === 'INR',
      razorpayKeyId: this.config.get<string>('RAZORPAY_KEY_ID') || null,
    };
  }

  async createRazorpayOrder(buyer: Buyer, input: CheckoutInput = { bookId: undefined }) {
    const keyId = this.config.get<string>('RAZORPAY_KEY_ID');
    const keySecret = this.config.get<string>('RAZORPAY_KEY_SECRET');
    if (!keyId || !keySecret) {
      throw new ServiceUnavailableException('Razorpay is not configured.');
    }

    const target = await this.resolveCheckout(input);
    await this.assertCanBuy(buyer.id, target);
    const pending = await this.findPendingOrder(buyer.id, target);
    if (pending) {
      this.assertPendingMatches(pending, target, 'RAZORPAY');
      if (!pending.providerOrderId) {
        throw new ConflictException('A checkout for this item is already in progress.');
      }
      return {
        id: pending.providerOrderId,
        paymentOrderId: pending.id,
        amount: pending.amountCents,
        currency: pending.currency,
        keyId,
        bookTitle: target.bookTitle,
        kind: target.kind,
      };
    }
    const order = await this.createPendingOrder(buyer.id, 'RAZORPAY', target);

    try {
      const response = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: target.amountCents,
          currency: target.currency,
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
        amount: target.amountCents,
        currency: target.currency,
        keyId,
        bookTitle: target.bookTitle,
        kind: target.kind,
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

  async createStripeSession(buyer: Buyer, input: CheckoutInput = { bookId: undefined }) {
    const stripe = this.getStripe();
    if (!this.config.get<string>('STRIPE_WEBHOOK_SECRET')) {
      throw new ServiceUnavailableException('Stripe webhook is not configured.');
    }
    const target = await this.resolveCheckout(input);
    await this.assertCanBuy(buyer.id, target);
    const pending = await this.findPendingOrder(buyer.id, target);
    if (pending) {
      this.assertPendingMatches(pending, target, 'STRIPE');
      if (!pending.providerOrderId) {
        throw new ConflictException('A checkout for this item is already in progress.');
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
    const order = await this.createPendingOrder(buyer.id, 'STRIPE', target);

    try {
      const webBaseUrl = (
        this.config.get<string>('WEB_BASE_URL') || 'http://localhost:5173'
      ).replace(/\/+$/, '');
      const cancelPath = target.bookId ? `/book/${target.bookId}` : '/membership';
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
        customer_email: buyer.email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: target.currency.toLowerCase(),
              unit_amount: target.amountCents,
              product_data: { name: target.bookTitle },
            },
          },
        ],
        metadata: { paymentOrderId: order.id, userId: buyer.id },
        success_url: `${webBaseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${webBaseUrl}${cancelPath}?checkout=cancelled`,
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

  private async resolveCheckout(input: CheckoutInput): Promise<CheckoutTarget> {
    const kind: CheckoutKind = input.kind ?? 'EBOOK';
    if (!['EBOOK', 'RENT_EBOOK', 'RENT_AUDIO', 'AUDIOBOOK', 'SUBSCRIPTION'].includes(kind)) {
      throw new BadRequestException('Unknown checkout type.');
    }
    if (kind === 'SUBSCRIPTION') {
      const plan = input.plan ? SUBSCRIPTION_PLANS[input.plan] : undefined;
      if (!plan) throw new BadRequestException('Choose a valid subscription plan.');
      return {
        kind,
        bookId: null,
        bookTitle: plan.name,
        amountCents: plan.priceCents,
        currency: plan.currency,
        days: null,
        plan: plan.id,
      };
    }
    if (!input.bookId) throw new BadRequestException('Book id is required.');
    const book = await this.getPurchasableBook(input.bookId, kind);
    const files = book.files;
    if (kind === 'RENT_EBOOK' || kind === 'RENT_AUDIO') {
      const days = Number(input.days);
      if (!RENTAL_DAYS.includes(days as (typeof RENTAL_DAYS)[number])) {
        throw new BadRequestException('Rental period must be 7, 14 or 30 days.');
      }
      const isAudio = kind === 'RENT_AUDIO';
      const fullPrice = isAudio ? book.audiobookPriceCents! : book.priceCents;
      const words = estimateWordCount(files.reduce((sum, file) => sum + file.sizeBytes, 0));
      return {
        kind,
        bookId: book.id,
        bookTitle: `${book.title} (${days}-day ${isAudio ? 'audiobook' : 'ebook'} rental)`,
        amountCents: rentalQuoteCents(fullPrice, words, days),
        currency: book.currency,
        days,
        plan: null,
      };
    }
    if (kind === 'AUDIOBOOK') {
      return {
        kind,
        bookId: book.id,
        bookTitle: `${book.title} audiobook`,
        amountCents: book.audiobookPriceCents!,
        currency: book.currency,
        days: null,
        plan: null,
      };
    }
    return {
      kind,
      bookId: book.id,
      bookTitle: book.title,
      amountCents: book.priceCents,
      currency: book.currency,
      days: null,
      plan: null,
    };
  }

  private async assertCanBuy(userId: string, target: CheckoutTarget) {
    if (target.kind === 'SUBSCRIPTION' || !target.bookId) return;
    const item = await this.prisma.libraryItem.findUnique({
      where: { userId_bookId: { userId, bookId: target.bookId } },
    });
    if (!item) return;
    const ownsEbook = item.hasEbook !== false;
    if ((target.kind === 'EBOOK' || target.kind === 'RENT_EBOOK') && ownsEbook) {
      throw new ConflictException('This ebook is already in your library.');
    }
    if ((target.kind === 'AUDIOBOOK' || target.kind === 'RENT_AUDIO') && item.hasAudio) {
      throw new ConflictException('This audiobook is already in your library.');
    }
  }

  private async findPendingOrder(userId: string, target: CheckoutTarget) {
    return this.prisma.paymentOrder.findFirst({
      where: target.kind === 'SUBSCRIPTION'
        ? { userId, kind: 'SUBSCRIPTION', subscriptionPlan: target.plan, status: 'PENDING' }
        : { userId, bookId: target.bookId, status: 'PENDING' },
      select: {
        id: true,
        provider: true,
        providerOrderId: true,
        amountCents: true,
        currency: true,
        kind: true,
        rentalDays: true,
        subscriptionPlan: true,
      },
    });
  }

  private assertPendingMatches(
    pending: { provider: string; kind: string; rentalDays: number | null; subscriptionPlan: string | null },
    target: CheckoutTarget,
    provider: string,
  ) {
    if (
      pending.provider !== provider ||
      pending.kind !== target.kind ||
      (pending.rentalDays ?? null) !== target.days ||
      (pending.subscriptionPlan ?? null) !== target.plan
    ) {
      throw new ConflictException('Another checkout for this item is already in progress.');
    }
  }

  private async getPurchasableBook(bookId: string, kind: CheckoutKind) {
    const book = await this.prisma.book.findUnique({
      where: { id: bookId },
      include: { files: { select: { format: true, sizeBytes: true } } },
    });
    if (!book || !book.files.some((file) => ['PDF', 'EPUB'].includes(file.format))) {
      throw new NotFoundException('The uploaded book is not available for purchase.');
    }
    if (!['USD', 'INR'].includes(book.currency)) {
      throw new BadRequestException('This book uses an unsupported payment currency.');
    }
    if (kind === 'AUDIOBOOK' || kind === 'RENT_AUDIO') {
      if (!book.audiobookPriceCents || !Number.isInteger(book.audiobookPriceCents) || book.audiobookPriceCents <= 0) {
        throw new BadRequestException('This book does not have a valid audiobook price.');
      }
    } else if (!Number.isInteger(book.priceCents) || book.priceCents <= 0) {
      throw new BadRequestException('This book does not have a valid purchase price.');
    }
    return book;
  }

  private async createPendingOrder(userId: string, provider: string, target: CheckoutTarget) {
    try {
      return await this.prisma.paymentOrder.create({
        data: {
          userId,
          bookId: target.bookId,
          kind: target.kind,
          rentalDays: target.days,
          subscriptionPlan: target.plan,
          provider,
          amountCents: target.amountCents,
          currency: target.currency,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A checkout for this item is already in progress.');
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
        select: {
          id: true,
          userId: true,
          bookId: true,
          kind: true,
          rentalDays: true,
          subscriptionPlan: true,
          amountCents: true,
          currency: true,
          status: true,
        },
      });
      if (!order) throw new NotFoundException('Payment order not found.');
      if (order.status !== 'PAID') {
        await transaction.paymentOrder.update({
          where: { id: order.id },
          data: { status: 'PAID', providerPaymentId, paidAt: new Date() },
        });
      }
      const now = new Date();
      if (order.kind === 'EBOOK' && order.bookId) {
        await transaction.libraryItem.upsert({
          where: { userId_bookId: { userId: order.userId, bookId: order.bookId } },
          update: { hasEbook: true },
          create: { userId: order.userId, bookId: order.bookId, hasEbook: true, hasAudio: false },
        });
      } else if (order.kind === 'AUDIOBOOK' && order.bookId) {
        await transaction.libraryItem.upsert({
          where: { userId_bookId: { userId: order.userId, bookId: order.bookId } },
          update: { hasAudio: true },
          create: { userId: order.userId, bookId: order.bookId, hasEbook: false, hasAudio: true },
        });
      } else if ((order.kind === 'RENT_EBOOK' || order.kind === 'RENT_AUDIO') && order.bookId) {
        const days = order.rentalDays ?? 7;
        await transaction.rental.create({
          data: {
            userId: order.userId,
            bookId: order.bookId,
            kind: order.kind === 'RENT_AUDIO' ? 'AUDIO' : 'EBOOK',
            days,
            priceCents: order.amountCents,
            currency: order.currency,
            startsAt: now,
            expiresAt: new Date(now.getTime() + days * 24 * 60 * 60 * 1000),
          },
        });
      } else if (order.kind === 'SUBSCRIPTION') {
        const plan = order.subscriptionPlan && order.subscriptionPlan in SUBSCRIPTION_PLANS
          ? SUBSCRIPTION_PLANS[order.subscriptionPlan as SubscriptionPlanId]
          : SUBSCRIPTION_PLANS.MONTHLY;
        const existing = await transaction.subscription.findUnique({
          where: { userId: order.userId },
        });
        const base = existing && existing.status === 'ACTIVE' && existing.periodEnd > now
          ? existing.periodEnd
          : now;
        const periodEnd = new Date(base.getTime() + plan.days * 24 * 60 * 60 * 1000);
        await transaction.subscription.upsert({
          where: { userId: order.userId },
          create: {
            userId: order.userId,
            plan: plan.id,
            status: 'ACTIVE',
            priceCents: order.amountCents,
            currency: order.currency,
            periodEnd,
          },
          update: {
            plan: plan.id,
            status: 'ACTIVE',
            priceCents: order.amountCents,
            currency: order.currency,
            periodEnd,
          },
        });
      }
      return { paid: true, bookId: order.bookId, kind: order.kind };
    });
  }
}
