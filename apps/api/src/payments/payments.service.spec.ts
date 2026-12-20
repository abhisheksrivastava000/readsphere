import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  const configValues: Record<string, string> = {};
  const config = {
    get: (name: string) => configValues[name],
  } as ConfigService;
  const prisma = {
    book: { findUnique: jest.fn() },
    libraryItem: { findUnique: jest.fn() },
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
});
