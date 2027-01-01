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
  AI_TOKEN_PACKS,
  RENTAL_DAYS,
  SUBSCRIPTION_PLANS,
  amountForCurrency,
  authorEarningsCents,
  normalizeCurrency,
  platformFeeCents,
  pricePair,
  estimateWordCount,
  rentalQuoteCents,
  type AiTokenPackId,
  type SubscriptionPlanId,
  type SupportedCurrency,
} from './pricing';
import { articleRequiresPayment } from '../space/article-access';
import {
  loadSellerPayoutProfile,
  readSellerKeys,
  type SellerPaymentKeys,
} from './seller-payouts';

type Buyer = { id: string; email: string };
type CheckoutKind = 'EBOOK' | 'RENT_EBOOK' | 'RENT_AUDIO' | 'AUDIOBOOK' | 'SUBSCRIPTION' | 'ARTICLE' | 'AI_TOKENS';
export type CheckoutInput = {
  bookId?: string;
  articleId?: string;
  kind?: CheckoutKind;
  days?: number;
  plan?: SubscriptionPlanId;
  tokenPack?: AiTokenPackId;
  currency?: SupportedCurrency;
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
  articleId: string | null;
  sellerId: string | null;
  bookTitle: string;
  amountCents: number;
  currency: string;
  days: number | null;
  plan: SubscriptionPlanId | null;
  pack: AiTokenPackId | null;
};
type PayoutProvider = 'RAZORPAY' | 'STRIPE';
type PayoutMode = 'DIRECT' | 'SELLER_KEYS';
type PayoutDestination = {
  provider: PayoutProvider;
  mode: PayoutMode;
  accountId: string | null;
  authorShareCents: number;
  platformFeeCents: number;
  sellerKeys: SellerPaymentKeys | null;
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
    const target = await this.resolveCheckout(input);
    await this.assertCanBuy(buyer.id, target);
    const payout = await this.resolvePayout(target, 'RAZORPAY');
    const sellerKeys = payout?.mode === 'SELLER_KEYS' ? payout.sellerKeys : null;
    const keyId = sellerKeys?.razorpayKeyId || this.config.get<string>('RAZORPAY_KEY_ID');
    const keySecret = sellerKeys?.razorpayKeySecret || this.config.get<string>('RAZORPAY_KEY_SECRET');
    if (!keyId || !keySecret) {
      throw new ServiceUnavailableException('Razorpay is not configured.');
    }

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
        articleId: target.articleId,
      };
    }
    const order = await this.createPendingOrder(buyer.id, 'RAZORPAY', target, payout);
    const orderBody: Record<string, unknown> = {
      amount: target.amountCents,
      currency: target.currency,
      receipt: order.id,
      payment_capture: 1,
    };
    if (payout?.mode === 'DIRECT' && payout.accountId && payout.authorShareCents > 0) {
      orderBody.transfers = [
        {
          account: payout.accountId,
          amount: payout.authorShareCents,
          currency: target.currency,
          notes: { payment_order_id: order.id },
        },
      ];
    }

    try {
      const response = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(orderBody),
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
        articleId: target.articleId,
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
    const order = await this.prisma.paymentOrder.findFirst({
      where: {
        providerOrderId: input.orderId,
        provider: 'RAZORPAY',
        userId,
      },
      select: {
        id: true,
        amountCents: true,
        currency: true,
        sellerId: true,
        payoutMode: true,
      },
    });
    if (!order) throw new NotFoundException('Payment order not found.');
    const sellerKeys =
      order.payoutMode === 'SELLER_KEYS'
        ? await this.getSellerKeys(order.sellerId, 'RAZORPAY')
        : null;
    const keyId = sellerKeys?.razorpayKeyId || this.config.get<string>('RAZORPAY_KEY_ID');
    const keySecret = sellerKeys?.razorpayKeySecret || this.config.get<string>('RAZORPAY_KEY_SECRET');
    if (!keyId || !keySecret) {
      throw new ServiceUnavailableException('Razorpay is not configured.');
    }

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
    const target = await this.resolveCheckout(input);
    await this.assertCanBuy(buyer.id, target);
    const payout = await this.resolvePayout(target, 'STRIPE');
    const sellerKeys = payout?.mode === 'SELLER_KEYS' ? payout.sellerKeys : null;
    const platformKey = this.config.get<string>('STRIPE_SECRET_KEY');
    if (!sellerKeys?.stripeRestrictedKey && !platformKey) {
      throw new ServiceUnavailableException('Stripe is not configured.');
    }
    const webhookSecret = sellerKeys?.stripeWebhookSecret || this.config.get<string>('STRIPE_WEBHOOK_SECRET');
    if (!webhookSecret) {
      throw new ServiceUnavailableException('Stripe webhook is not configured.');
    }
    const stripe = sellerKeys?.stripeRestrictedKey
      ? this.getStripeWithKey(sellerKeys.stripeRestrictedKey)
      : this.getStripe();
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
    const order = await this.createPendingOrder(buyer.id, 'STRIPE', target, payout);

    try {
      const webBaseUrl = (
        this.config.get<string>('WEB_BASE_URL') || 'http://localhost:5173'
      ).replace(/\/+$/, '');
      const cancelPath = target.bookId ? `/book/${target.bookId}` : target.articleId ? '/space' : '/membership';
      const sessionParams: Stripe.Checkout.SessionCreateParams = {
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
      };
      if (payout?.mode === 'DIRECT' && payout.accountId) {
        sessionParams.payment_intent_data = {
          transfer_data: { destination: payout.accountId },
          ...(payout.platformFeeCents > 0 ? { application_fee_amount: payout.platformFeeCents } : {}),
        };
      }
      const session = await stripe.checkout.sessions.create(sessionParams);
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
    const order = await this.prisma.paymentOrder.findFirst({
      where: {
        providerOrderId: sessionId,
        provider: 'STRIPE',
        userId,
      },
      select: {
        id: true,
        sellerId: true,
        payoutMode: true,
      },
    });
    if (!order) throw new NotFoundException('Payment order not found.');
    const sellerKeys =
      order.payoutMode === 'SELLER_KEYS'
        ? await this.getSellerKeys(order.sellerId, 'STRIPE')
        : null;
    const stripe = sellerKeys?.stripeRestrictedKey
      ? this.getStripeWithKey(sellerKeys.stripeRestrictedKey)
      : this.getStripe();
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.metadata?.paymentOrderId !== order.id || session.metadata?.userId !== userId) {
      throw new UnauthorizedException('This checkout session does not belong to you.');
    }
    if (session.payment_status !== 'paid') {
      return { paid: false, pending: true };
    }
    return this.fulfillOrder(order.id, session.payment_intent?.toString() || session.id);
  }

  async handleStripeWebhook(rawBody: Buffer, signature?: string) {
    if (!Buffer.isBuffer(rawBody) || !signature) {
      throw new BadRequestException('Invalid Stripe webhook request.');
    }
    let parsed: {
      data?: { object?: { id?: string; metadata?: { paymentOrderId?: string } } };
    };
    try {
      parsed = JSON.parse(rawBody.toString('utf8')) as typeof parsed;
    } catch {
      throw new BadRequestException('Invalid Stripe webhook payload.');
    }
    const object = parsed.data?.object;
    let order: { id: string; sellerId: string | null; payoutMode: string } | null = null;
    if (typeof object?.metadata?.paymentOrderId === 'string') {
      order = await this.prisma.paymentOrder.findFirst({
        where: { id: object.metadata.paymentOrderId, provider: 'STRIPE' },
        select: { id: true, sellerId: true, payoutMode: true },
      });
    }
    if (!order && typeof object?.id === 'string') {
      order = await this.prisma.paymentOrder.findFirst({
        where: { providerOrderId: object.id, provider: 'STRIPE' },
        select: { id: true, sellerId: true, payoutMode: true },
      });
    }
    const sellerKeys =
      order?.payoutMode === 'SELLER_KEYS'
        ? await this.getSellerKeys(order.sellerId, 'STRIPE')
        : null;
    const webhookSecret = sellerKeys?.stripeWebhookSecret || this.config.get<string>('STRIPE_WEBHOOK_SECRET');
    if (!webhookSecret) {
      throw new ServiceUnavailableException('Stripe webhook is not configured.');
    }
    const stripe = sellerKeys?.stripeRestrictedKey
      ? this.getStripeWithKey(sellerKeys.stripeRestrictedKey)
      : this.config.get<string>('STRIPE_SECRET_KEY')
        ? this.getStripe()
        : null;
    if (!stripe) throw new ServiceUnavailableException('Stripe is not configured.');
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
    if (!Buffer.isBuffer(rawBody) || !signature) {
      throw new BadRequestException('Invalid Razorpay webhook request.');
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
    const paymentOrderId = event.payload?.payment?.entity?.order_id;
    const order = paymentOrderId
      ? await this.prisma.paymentOrder.findFirst({
          where: { providerOrderId: paymentOrderId, provider: 'RAZORPAY' },
          select: {
            id: true,
            amountCents: true,
            currency: true,
            sellerId: true,
            payoutMode: true,
          },
        })
      : null;
    const sellerKeys =
      order?.payoutMode === 'SELLER_KEYS'
        ? await this.getSellerKeys(order.sellerId, 'RAZORPAY')
        : null;
    const webhookSecret = sellerKeys?.razorpayWebhookSecret || this.config.get<string>('RAZORPAY_WEBHOOK_SECRET');
    if (!webhookSecret) {
      throw new ServiceUnavailableException('Razorpay webhook is not configured.');
    }
    const expected = createHmac('sha256', webhookSecret).update(rawBody).digest();
    const supplied = Buffer.from(signature, 'hex');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new UnauthorizedException('Invalid Razorpay webhook signature.');
    }
    if (event.event === 'payment.captured') {
      const payment = event.payload?.payment?.entity;
      if (!payment?.id || !payment.order_id || payment.status !== 'captured') {
        throw new BadRequestException('Razorpay webhook is missing captured payment details.');
      }
      if (!order) throw new NotFoundException('Payment order not found.');
      if (payment.amount !== order.amountCents || payment.currency !== order.currency) {
        throw new BadRequestException('Razorpay payment amount does not match the order.');
      }
      await this.fulfillOrder(order.id, payment.id);
    }
    return { received: true };
  }

  async getOptionsForCheckout(
    currency?: string,
    input: { bookId?: string; articleId?: string } = {},
  ) {
    const options = this.getOptions(currency);
    let sellerId: string | null = null;
    if (input.articleId) {
      const article = await this.prisma.article.findUnique({
        where: { id: input.articleId },
        select: { authorId: true },
      });
      sellerId = article?.authorId ?? null;
    } else if (input.bookId) {
      const project = await this.prisma.studioProject.findFirst({
        where: { bookId: input.bookId },
        select: { userId: true },
      });
      sellerId = project?.userId ?? null;
    }
    if (sellerId) {
      const profile = await loadSellerPayoutProfile(this.prisma, sellerId);
      const razorpayKeys = readSellerKeys(profile, this.config, 'RAZORPAY');
      const stripeKeys = readSellerKeys(profile, this.config, 'STRIPE');
      if (razorpayKeys?.razorpayKeyId && razorpayKeys.razorpayKeySecret) {
        options.razorpay = true;
      }
      if (stripeKeys?.stripeRestrictedKey) {
        options.stripe = true;
        options.stripeUpi = normalizeCurrency(currency) === 'INR';
      }
    }
    return options;
  }

  private async resolveCheckout(input: CheckoutInput): Promise<CheckoutTarget> {
    const kind: CheckoutKind = input.kind ?? 'EBOOK';
    const requestedCurrency = input.currency ? normalizeCurrency(input.currency) : null;
    if (!['EBOOK', 'RENT_EBOOK', 'RENT_AUDIO', 'AUDIOBOOK', 'SUBSCRIPTION', 'ARTICLE', 'AI_TOKENS'].includes(kind)) {
      throw new BadRequestException('Unknown checkout type.');
    }
    if (kind === 'AI_TOKENS') {
      const pack = input.tokenPack ? AI_TOKEN_PACKS[input.tokenPack] : undefined;
      if (!pack) throw new BadRequestException('Choose a valid AI token pack.');
      const currency = requestedCurrency ?? 'USD';
      return {
        kind,
        bookId: null,
        articleId: null,
        sellerId: null,
        bookTitle: pack.name,
        amountCents: currency === 'INR' ? pack.priceInrCents : pack.priceCents,
        currency,
        days: null,
        plan: null,
        pack: pack.id,
      };
    }
    if (kind === 'ARTICLE') {
      if (!input.articleId) throw new BadRequestException('Article id is required.');
      const article = await this.prisma.article.findUnique({
        where: { id: input.articleId },
        select: {
          id: true,
          authorId: true,
          title: true,
          status: true,
          visibility: true,
          body: true,
          priceCents: true,
          priceInrCents: true,
          currency: true,
        },
      });
      if (!article || article.status !== 'PUBLISHED') {
        throw new NotFoundException('This article is not available for purchase.');
      }
      if (articleRequiresPayment(article) !== 'purchase') {
        throw new BadRequestException('This article does not need a one-time purchase.');
      }
      if (!['USD', 'INR'].includes(article.currency)) {
        throw new BadRequestException('This article uses an unsupported payment currency.');
      }
      const prices = pricePair(article.priceCents, article.priceInrCents, article.currency);
      const currency = requestedCurrency ?? normalizeCurrency(article.currency);
      const amountCents = amountForCurrency(prices, currency);
      if (!Number.isInteger(amountCents) || amountCents <= 0) {
        throw new BadRequestException('This article does not have a valid price.');
      }
      return {
        kind,
        bookId: null,
        articleId: article.id,
        sellerId: article.authorId,
        bookTitle: article.title.trim() || 'Paid article',
        amountCents,
        currency,
        days: null,
        plan: null,
        pack: null,
      };
    }
    if (kind === 'SUBSCRIPTION') {
      const plan = input.plan ? SUBSCRIPTION_PLANS[input.plan] : undefined;
      if (!plan) throw new BadRequestException('Choose a valid subscription plan.');
      const currency = requestedCurrency ?? 'USD';
      return {
        kind,
        bookId: null,
        articleId: null,
        sellerId: null,
        bookTitle: plan.name,
        amountCents: currency === 'INR' ? plan.priceInrCents : plan.priceCents,
        currency,
        days: null,
        plan: plan.id,
        pack: null,
      };
    }
    if (!input.bookId) throw new BadRequestException('Book id is required.');
    const book = await this.getPurchasableBook(input.bookId, kind);
    const currency = requestedCurrency ?? normalizeCurrency(book.currency);
    const studioProject = await this.prisma.studioProject.findFirst({
      where: { bookId: book.id },
      select: { userId: true },
    });
    const sellerId = studioProject?.userId ?? null;
    const files = book.files;
    if (kind === 'RENT_EBOOK' || kind === 'RENT_AUDIO') {
      const days = Number(input.days);
      if (!RENTAL_DAYS.includes(days as (typeof RENTAL_DAYS)[number])) {
        throw new BadRequestException('Rental period must be 7, 14 or 30 days.');
      }
      const isAudio = kind === 'RENT_AUDIO';
      const prices = isAudio
        ? pricePair(book.audiobookPriceCents ?? 0, book.audiobookPriceInrCents, book.currency)
        : pricePair(book.priceCents, book.priceInrCents, book.currency);
      const fullPrice = amountForCurrency(prices, currency);
      const words = estimateWordCount(files.reduce((sum, file) => sum + file.sizeBytes, 0));
      return {
        kind,
        bookId: book.id,
        articleId: null,
        sellerId,
        bookTitle: `${book.title} (${days}-day ${isAudio ? 'audiobook' : 'ebook'} rental)`,
        amountCents: rentalQuoteCents(fullPrice, words, days),
        currency,
        days,
        plan: null,
        pack: null,
      };
    }
    if (kind === 'AUDIOBOOK') {
      const prices = pricePair(book.audiobookPriceCents ?? 0, book.audiobookPriceInrCents, book.currency);
      return {
        kind,
        bookId: book.id,
        articleId: null,
        sellerId,
        bookTitle: `${book.title} audiobook`,
        amountCents: amountForCurrency(prices, currency),
        currency,
        days: null,
        plan: null,
        pack: null,
      };
    }
    const prices = pricePair(book.priceCents, book.priceInrCents, book.currency);
    return {
      kind,
      bookId: book.id,
      articleId: null,
      sellerId,
      bookTitle: book.title,
      amountCents: amountForCurrency(prices, currency),
      currency,
      days: null,
      plan: null,
      pack: null,
    };
  }

  private async assertCanBuy(userId: string, target: CheckoutTarget) {
    if (target.kind === 'AI_TOKENS') {
      const subscription = await this.prisma.subscription.findUnique({ where: { userId } });
      if (!subscription || subscription.status !== 'ACTIVE' || subscription.periodEnd <= new Date()) {
        throw new BadRequestException('AI token packs need an active membership.');
      }
      return;
    }
    if (target.kind === 'ARTICLE' && target.articleId) {
      const article = await this.prisma.article.findUnique({
        where: { id: target.articleId },
        select: { authorId: true },
      });
      if (article?.authorId === userId) {
        throw new ConflictException('You cannot buy your own article.');
      }
      const purchase = await this.prisma.articlePurchase.findUnique({
        where: { articleId_userId: { articleId: target.articleId, userId } },
      });
      if (purchase) throw new ConflictException('This article is already unlocked.');
      return;
    }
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
        : target.kind === 'AI_TOKENS'
          ? { userId, kind: 'AI_TOKENS', tokenPack: target.pack, status: 'PENDING' }
          : target.kind === 'ARTICLE'
          ? { userId, kind: 'ARTICLE', articleId: target.articleId, status: 'PENDING' }
          : { userId, bookId: target.bookId, status: 'PENDING' },
      select: {
        id: true,
        provider: true,
        providerOrderId: true,
        amountCents: true,
        currency: true,
        kind: true,
        articleId: true,
        rentalDays: true,
        subscriptionPlan: true,
        tokenPack: true,
      },
    });
  }

  private assertPendingMatches(
    pending: { provider: string; kind: string; articleId?: string | null; rentalDays: number | null; subscriptionPlan: string | null; tokenPack?: string | null; currency: string },
    target: CheckoutTarget,
    provider: string,
  ) {
    if (
      pending.provider !== provider ||
      pending.kind !== target.kind ||
      (pending.articleId ?? null) !== target.articleId ||
      (pending.rentalDays ?? null) !== target.days ||
      (pending.subscriptionPlan ?? null) !== target.plan ||
      (pending.tokenPack ?? null) !== target.pack ||
      pending.currency !== target.currency
    ) {
      throw new ConflictException('Another checkout for this item is already in progress.');
    }
  }

  private async getPurchasableBook(bookId: string, kind: CheckoutKind) {
    const book = await this.prisma.book.findUnique({
      where: { id: bookId },
      include: { files: { select: { format: true, sizeBytes: true } } },
    });
    if (!book || book.isPublished === false || !book.files.some((file) => ['PDF', 'EPUB'].includes(file.format))) {
      throw new NotFoundException('The uploaded book is not available for purchase.');
    }
    if (!['USD', 'INR'].includes(book.currency)) {
      throw new BadRequestException('This book uses an unsupported payment currency.');
    }
    if (kind === 'AUDIOBOOK' || kind === 'RENT_AUDIO') {
      const prices = pricePair(book.audiobookPriceCents ?? 0, book.audiobookPriceInrCents, book.currency);
      if (!book.audiobookPriceCents || prices.usdCents <= 0 || prices.inrCents <= 0) {
        throw new BadRequestException('This book does not have a valid audiobook price in USD and INR.');
      }
    } else {
      const prices = pricePair(book.priceCents, book.priceInrCents, book.currency);
      if (prices.usdCents <= 0 || prices.inrCents <= 0) {
        throw new BadRequestException('This book does not have a valid purchase price in USD and INR.');
      }
    }
    return book;
  }

  private async resolvePayout(target: CheckoutTarget, provider: PayoutProvider): Promise<PayoutDestination | null> {
    if (!target.sellerId) return null;
    const profile = await loadSellerPayoutProfile(this.prisma, target.sellerId);
    if (!profile) return null;
    const sellerKeys = readSellerKeys(profile, this.config, provider);
    const usableSellerKeys = provider === 'RAZORPAY'
      ? Boolean(sellerKeys?.razorpayKeyId && sellerKeys.razorpayKeySecret)
      : Boolean(sellerKeys?.stripeRestrictedKey);
    if (sellerKeys && usableSellerKeys) {
      return {
        provider,
        mode: 'SELLER_KEYS',
        accountId: null,
        authorShareCents: target.amountCents,
        platformFeeCents: 0,
        sellerKeys,
      };
    }
    const accountId = (provider === 'RAZORPAY' ? profile.razorpayAccountId : profile.stripeAccountId)?.trim();
    if (!accountId) return null;
    if (provider === 'STRIPE' && profile.stripeOnboardingComplete === false) return null;
    return {
      provider,
      mode: 'DIRECT',
      accountId,
      authorShareCents: authorEarningsCents(target.amountCents),
      platformFeeCents: platformFeeCents(target.amountCents),
      sellerKeys: null,
    };
  }

  private async getSellerKeys(sellerId: string | null, provider: PayoutProvider) {
    if (!sellerId) return null;
    const profile = await loadSellerPayoutProfile(this.prisma, sellerId);
    return readSellerKeys(profile, this.config, provider);
  }

  private async createPendingOrder(userId: string, provider: string, target: CheckoutTarget, payout: PayoutDestination | null) {
    const creatorSale = Boolean(target.sellerId);
    const authorEarnings = creatorSale
      ? (payout?.authorShareCents ?? authorEarningsCents(target.amountCents))
      : 0;
    const platformFee = creatorSale
      ? (payout?.platformFeeCents ?? platformFeeCents(target.amountCents))
      : 0;
    try {
      return await this.prisma.paymentOrder.create({
        data: {
          userId,
          bookId: target.bookId,
          articleId: target.articleId,
          kind: target.kind,
          rentalDays: target.days,
          subscriptionPlan: target.plan,
          tokenPack: target.pack,
          sellerId: target.sellerId,
          authorEarningsCents: authorEarnings,
          platformFeeCents: platformFee,
          payoutProvider: payout?.provider ?? null,
          payoutAccountId: payout?.accountId ?? null,
          payoutMode: payout ? payout.mode : 'PLATFORM',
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

  private getStripeWithKey(key: string) {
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
          articleId: true,
          kind: true,
          rentalDays: true,
          subscriptionPlan: true,
          tokenPack: true,
          amountCents: true,
          currency: true,
          status: true,
          authorEarningsCents: true,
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
      if (order.kind === 'ARTICLE' && order.articleId) {
        const existing = await transaction.articlePurchase.findUnique({
          where: { articleId_userId: { articleId: order.articleId, userId: order.userId } },
          select: { id: true },
        });
        if (!existing) {
          await transaction.articlePurchase.create({
            data: {
              articleId: order.articleId,
              userId: order.userId,
              paymentOrderId: order.id,
              amountCents: order.amountCents,
              currency: order.currency,
              authorEarningsCents: order.authorEarningsCents > 0
                ? order.authorEarningsCents
                : authorEarningsCents(order.amountCents),
            },
          });
        }
      } else if (order.kind === 'EBOOK' && order.bookId) {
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
            expiryReminderSentAt: null,
            aiTokensUsed: 0,
            aiTokensBonus: 0,
          },
        });
      } else if (order.kind === 'AI_TOKENS') {
        const pack = order.tokenPack && order.tokenPack in AI_TOKEN_PACKS
          ? AI_TOKEN_PACKS[order.tokenPack as AiTokenPackId]
          : null;
        if (pack) {
          await transaction.subscription.updateMany({
            where: { userId: order.userId, status: 'ACTIVE', periodEnd: { gt: now } },
            data: { aiTokensBonus: { increment: pack.aiTokens } },
          });
        }
      }
      return { paid: true, bookId: order.bookId, articleId: order.articleId, kind: order.kind };
    });
  }
}
