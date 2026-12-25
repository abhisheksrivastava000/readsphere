import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from './payments.service';
import { encryptSecret } from './payout-crypto';

describe('PaymentsService', () => {
  const configValues: Record<string, string> = {};
  const config = {
    get: (name: string) => configValues[name],
  } as ConfigService;
  const prisma = {
    book: { findUnique: jest.fn() },
    libraryItem: { findUnique: jest.fn() },
    studioProject: { findFirst: jest.fn() },
    userProfile: { findUnique: jest.fn() },
    paymentOrder: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  } as unknown as PrismaService;
  let service: PaymentsService;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(configValues).forEach((key) => delete configValues[key]);
    service = new PaymentsService(prisma, config);
  });

  it('enables only configured providers and indicates Stripe UPI only for INR', () => {
    configValues.RAZORPAY_KEY_ID = 'rzp_test_public';
    configValues.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
    configValues.STRIPE_SECRET_KEY = 'sk_test_secret';
    configValues.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';

    expect(service.getOptions('INR')).toEqual({
      razorpay: true,
      stripe: true,
      stripeUpi: true,
      razorpayKeyId: 'rzp_test_public',
    });
    expect(service.getOptions('USD').stripeUpi).toBe(false);
  });

  it('creates a Razorpay order when API credentials are set without a webhook secret', async () => {
    configValues.RAZORPAY_KEY_ID = 'rzp_test_public';
    configValues.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
    (prisma.book.findUnique as jest.Mock).mockResolvedValue({
      id: 'book-1',
      title: 'Test Book',
      priceCents: 9900,
      currency: 'INR',
      files: [{ format: 'EPUB' }],
    });
    (prisma.libraryItem.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.create as jest.Mock).mockResolvedValue({ id: 'local-order' });
    (prisma.paymentOrder.update as jest.Mock).mockResolvedValue({});
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'razorpay-order' }),
    } as Response);

    await expect(
      service.createRazorpayOrder({ id: 'user-1', email: 'reader@example.com' }, { bookId: 'book-1' }),
    ).resolves.toMatchObject({
      id: 'razorpay-order',
      paymentOrderId: 'local-order',
      amount: 9900,
      currency: 'INR',
      keyId: 'rzp_test_public',
    });

    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockRestore();
  });

  it('routes a Razorpay order to the author linked account and keeps the app fee', async () => {
    configValues.RAZORPAY_KEY_ID = 'rzp_test_public';
    configValues.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
    (prisma.book.findUnique as jest.Mock).mockResolvedValue({
      id: 'book-1',
      title: 'Author Book',
      priceCents: 10000,
      currency: 'INR',
      files: [{ format: 'EPUB' }],
    });
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue({ userId: 'author-1' });
    (prisma.userProfile.findUnique as jest.Mock).mockResolvedValue({
      razorpayAccountId: 'acc_AUTHOR123',
      stripeAccountId: null,
    });
    (prisma.libraryItem.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.create as jest.Mock).mockResolvedValue({ id: 'local-order' });
    (prisma.paymentOrder.update as jest.Mock).mockResolvedValue({});
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'razorpay-order' }),
    } as Response);

    await service.createRazorpayOrder({ id: 'user-1', email: 'reader@example.com' }, { bookId: 'book-1' });

    const requestInit = fetch.mock.calls[0][1] as RequestInit;
    const payload = JSON.parse(String(requestInit.body));
    expect(payload).toMatchObject({
      amount: 10000,
      currency: 'INR',
      transfers: [{ account: 'acc_AUTHOR123', amount: 9000, currency: 'INR' }],
    });
    expect(prisma.paymentOrder.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sellerId: 'author-1',
        authorEarningsCents: 9000,
        platformFeeCents: 1000,
        payoutProvider: 'RAZORPAY',
        payoutAccountId: 'acc_AUTHOR123',
        payoutMode: 'DIRECT',
      }),
    });
    fetch.mockRestore();
  });

  it('sends Stripe checkout payments to the author connected account with an application fee', async () => {
    configValues.STRIPE_SECRET_KEY = 'sk_test_secret';
    configValues.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
    (prisma.book.findUnique as jest.Mock).mockResolvedValue({
      id: 'book-1',
      title: 'Author Book',
      priceCents: 10000,
      currency: 'USD',
      files: [{ format: 'EPUB' }],
    });
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue({ userId: 'author-1' });
    (prisma.userProfile.findUnique as jest.Mock).mockResolvedValue({
      razorpayAccountId: null,
      stripeAccountId: 'acct_AUTHOR123',
    });
    (prisma.libraryItem.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.create as jest.Mock).mockResolvedValue({ id: 'local-order' });
    (prisma.paymentOrder.update as jest.Mock).mockResolvedValue({});
    const createSession = jest.fn().mockResolvedValue({ id: 'cs_test', url: 'https://checkout.stripe.test/session' });
    jest
      .spyOn(service as unknown as { getStripe: () => unknown }, 'getStripe')
      .mockReturnValue({ checkout: { sessions: { create: createSession } } });

    await expect(
      service.createStripeSession({ id: 'user-1', email: 'reader@example.com' }, { bookId: 'book-1' }),
    ).resolves.toEqual({ url: 'https://checkout.stripe.test/session' });

    const params = createSession.mock.calls[0][0] as Record<string, unknown>;
    expect(params.payment_intent_data).toEqual({
      transfer_data: { destination: 'acct_AUTHOR123' },
      application_fee_amount: 1000,
    });
    expect(prisma.paymentOrder.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sellerId: 'author-1',
        authorEarningsCents: 9000,
        platformFeeCents: 1000,
        payoutProvider: 'STRIPE',
        payoutAccountId: 'acct_AUTHOR123',
        payoutMode: 'DIRECT',
      }),
    });
  });

  it('charges the selected USD or INR price for a dual-priced book', async () => {
    configValues.RAZORPAY_KEY_ID = 'rzp_test_public';
    configValues.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
    (prisma.book.findUnique as jest.Mock).mockResolvedValue({
      id: 'book-1',
      title: 'Dual Price Book',
      priceCents: 1000,
      priceInrCents: 83000,
      audiobookPriceCents: null,
      audiobookPriceInrCents: null,
      currency: 'USD',
      files: [{ format: 'EPUB', sizeBytes: 12000 }],
    });
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.libraryItem.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.create as jest.Mock).mockResolvedValue({ id: 'local-order' });
    (prisma.paymentOrder.update as jest.Mock).mockResolvedValue({});
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'razorpay-order' }),
    } as Response);

    await service.createRazorpayOrder({ id: 'user-1', email: 'reader@example.com' }, { bookId: 'book-1', currency: 'USD' });
    await service.createRazorpayOrder({ id: 'user-1', email: 'reader@example.com' }, { bookId: 'book-1', currency: 'INR' });

    const usdPayload = JSON.parse(String((fetch.mock.calls[0][1] as RequestInit).body));
    const inrPayload = JSON.parse(String((fetch.mock.calls[1][1] as RequestInit).body));
    expect(usdPayload).toMatchObject({ amount: 1000, currency: 'USD' });
    expect(inrPayload).toMatchObject({ amount: 83000, currency: 'INR' });
    fetch.mockRestore();
  });

  it('charges both USD and INR prices for membership plans', async () => {
    configValues.RAZORPAY_KEY_ID = 'rzp_test_public';
    configValues.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
    (prisma.paymentOrder.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.create as jest.Mock).mockResolvedValue({ id: 'local-order' });
    (prisma.paymentOrder.update as jest.Mock).mockResolvedValue({});
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'razorpay-order' }),
    } as Response);

    await service.createRazorpayOrder(
      { id: 'user-1', email: 'reader@example.com' },
      { kind: 'SUBSCRIPTION', plan: 'MONTHLY', currency: 'USD' },
    );
    await service.createRazorpayOrder(
      { id: 'user-1', email: 'reader@example.com' },
      { kind: 'SUBSCRIPTION', plan: 'MONTHLY', currency: 'INR' },
    );

    const usdPayload = JSON.parse(String((fetch.mock.calls[0][1] as RequestInit).body));
    const inrPayload = JSON.parse(String((fetch.mock.calls[1][1] as RequestInit).body));
    expect(usdPayload).toMatchObject({ amount: 999, currency: 'USD' });
    expect(inrPayload).toMatchObject({ amount: 29900, currency: 'INR' });
    fetch.mockRestore();
  });

  it('rejects invalid Razorpay signatures before contacting the payment provider', async () => {
    configValues.RAZORPAY_KEY_ID = 'rzp_test_public';
    configValues.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
    (prisma.paymentOrder.findFirst as jest.Mock).mockResolvedValue({
      id: 'order-local',
      amountCents: 1200,
      currency: 'USD',
    });

    await expect(service.verifyRazorpayPayment('user-1', {
      orderId: 'order-provider',
      paymentId: 'payment-provider',
      signature: 'invalid',
    })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.paymentOrder.findFirst).toHaveBeenCalled();
  });

  it('does not fulfill a Razorpay payment that was not captured for the stored order amount', async () => {
    configValues.RAZORPAY_KEY_ID = 'rzp_test_public';
    configValues.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
    const orderId = 'order-provider';
    const paymentId = 'payment-provider';
    const signature = createHmac('sha256', configValues.RAZORPAY_KEY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    (prisma.paymentOrder.findFirst as jest.Mock).mockResolvedValue({
      id: 'order-local',
      amountCents: 1200,
      currency: 'USD',
    });
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        order_id: orderId,
        status: 'captured',
        amount: 100,
        currency: 'USD',
      }),
    } as Response);

    await expect(service.verifyRazorpayPayment('user-1', {
      orderId,
      paymentId,
      signature,
    })).rejects.toThrow('The Razorpay payment has not been captured.');
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockRestore();
  });

  it('uses a seller Razorpay key and sends the full sale to the seller', async () => {
    configValues.PAYOUT_ENCRYPTION_KEY = 'test-payout-key';
    const profile = {
      razorpayAccountId: null,
      stripeAccountId: null,
      stripeOnboardingComplete: null,
      razorpayKeyId: 'rzp_test_seller123',
      razorpayKeySecretEnc: encryptSecret('seller-secret-key', config),
      razorpayWebhookSecretEnc: encryptSecret('seller-webhook-secret', config),
      stripePublishableKey: null,
      stripeRestrictedKeyEnc: null,
      stripeWebhookSecretEnc: null,
    };
    (prisma.book.findUnique as jest.Mock).mockResolvedValue({
      id: 'book-1',
      title: 'Seller Book',
      priceCents: 10000,
      currency: 'INR',
      files: [{ format: 'EPUB' }],
    });
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue({ userId: 'author-1' });
    (prisma.userProfile.findUnique as jest.Mock).mockResolvedValue(profile);
    (prisma.libraryItem.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.create as jest.Mock).mockResolvedValue({ id: 'local-order' });
    (prisma.paymentOrder.update as jest.Mock).mockResolvedValue({});
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'razorpay-order' }),
    } as Response);

    await expect(
      service.createRazorpayOrder({ id: 'user-1', email: 'reader@example.com' }, { bookId: 'book-1' }),
    ).resolves.toMatchObject({ id: 'razorpay-order', keyId: 'rzp_test_seller123', amount: 10000 });

    const requestInit = fetch.mock.calls[0][1] as RequestInit;
    const headers = requestInit.headers as Record<string, string>;
    expect(headers.Authorization).toBe(
      `Basic ${Buffer.from('rzp_test_seller123:seller-secret-key').toString('base64')}`,
    );
    const payload = JSON.parse(String(requestInit.body));
    expect(payload.amount).toBe(10000);
    expect(payload.transfers).toBeUndefined();
    expect(prisma.paymentOrder.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sellerId: 'author-1',
        authorEarningsCents: 10000,
        platformFeeCents: 0,
        payoutProvider: 'RAZORPAY',
        payoutAccountId: null,
        payoutMode: 'SELLER_KEYS',
      }),
    });
    fetch.mockRestore();
  });

  it('verifies a seller-key Razorpay signature with the seller key secret', async () => {
    configValues.PAYOUT_ENCRYPTION_KEY = 'test-payout-key';
    const orderId = 'order-provider';
    const paymentId = 'payment-provider';
    const sellerSecret = 'seller-secret-key';
    const signature = createHmac('sha256', sellerSecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    (prisma.paymentOrder.findFirst as jest.Mock).mockResolvedValue({
      id: 'order-local',
      amountCents: 10000,
      currency: 'INR',
      sellerId: 'author-1',
      payoutMode: 'SELLER_KEYS',
    });
    (prisma.userProfile.findUnique as jest.Mock).mockResolvedValue({
      razorpayAccountId: null,
      stripeAccountId: null,
      razorpayKeyId: 'rzp_test_seller123',
      razorpayKeySecretEnc: encryptSecret(sellerSecret, config),
      razorpayWebhookSecretEnc: encryptSecret('seller-webhook-secret', config),
    });
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        order_id: orderId,
        status: 'captured',
        amount: 100,
        currency: 'INR',
      }),
    } as Response);

    await expect(service.verifyRazorpayPayment('user-1', {
      orderId,
      paymentId,
      signature,
    })).rejects.toThrow('The Razorpay payment has not been captured.');
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockRestore();
  });

  it('creates a Stripe session with the seller restricted key and no platform transfer', async () => {
    configValues.PAYOUT_ENCRYPTION_KEY = 'test-payout-key';
    (prisma.book.findUnique as jest.Mock).mockResolvedValue({
      id: 'book-1',
      title: 'Seller Book',
      priceCents: 10000,
      priceInrCents: 830000,
      currency: 'USD',
      files: [{ format: 'EPUB' }],
    });
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue({ userId: 'author-1' });
    (prisma.userProfile.findUnique as jest.Mock).mockResolvedValue({
      razorpayAccountId: null,
      stripeAccountId: null,
      stripeOnboardingComplete: null,
      razorpayKeyId: null,
      razorpayKeySecretEnc: null,
      razorpayWebhookSecretEnc: null,
      stripePublishableKey: 'pk_test_seller123',
      stripeRestrictedKeyEnc: encryptSecret('rk_test_seller_restricted', config),
      stripeWebhookSecretEnc: encryptSecret('whsec_seller_secret', config),
    });
    (prisma.libraryItem.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.paymentOrder.create as jest.Mock).mockResolvedValue({ id: 'local-order' });
    (prisma.paymentOrder.update as jest.Mock).mockResolvedValue({});
    const createSession = jest.fn().mockResolvedValue({ id: 'cs_test', url: 'https://checkout.stripe.test/session' });
    const stripeSpy = jest
      .spyOn(service as unknown as { getStripeWithKey: (key: string) => unknown }, 'getStripeWithKey')
      .mockReturnValue({ checkout: { sessions: { create: createSession } } });

    await expect(
      service.createStripeSession({ id: 'user-1', email: 'reader@example.com' }, { bookId: 'book-1' }),
    ).resolves.toEqual({ url: 'https://checkout.stripe.test/session' });

    expect(stripeSpy).toHaveBeenCalledWith('rk_test_seller_restricted');
    const params = createSession.mock.calls[0][0] as Record<string, unknown>;
    expect(params.payment_intent_data).toBeUndefined();
    expect(prisma.paymentOrder.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sellerId: 'author-1',
        authorEarningsCents: 10000,
        platformFeeCents: 0,
        payoutProvider: 'STRIPE',
        payoutAccountId: null,
        payoutMode: 'SELLER_KEYS',
      }),
    });
  });

  it('offers providers that a seller configured with their own credentials', async () => {
    configValues.PAYOUT_ENCRYPTION_KEY = 'test-payout-key';
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue({ userId: 'author-1' });
    (prisma.userProfile.findUnique as jest.Mock).mockResolvedValue({
      razorpayAccountId: null,
      stripeAccountId: null,
      stripeOnboardingComplete: null,
      razorpayKeyId: 'rzp_test_seller123',
      razorpayKeySecretEnc: encryptSecret('seller-secret-key', config),
      razorpayWebhookSecretEnc: encryptSecret('seller-webhook-secret', config),
      stripePublishableKey: 'pk_test_seller123',
      stripeRestrictedKeyEnc: encryptSecret('rk_test_seller_restricted', config),
      stripeWebhookSecretEnc: encryptSecret('whsec_seller_secret', config),
    });

    await expect(service.getOptionsForCheckout('INR', { bookId: 'book-1' })).resolves.toEqual({
      razorpay: true,
      stripe: true,
      stripeUpi: true,
      razorpayKeyId: null,
    });
  });
});
