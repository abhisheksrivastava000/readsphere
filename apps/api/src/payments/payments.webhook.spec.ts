import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { json, raw } from 'express';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { VerifiedEmailGuard } from '../auth/verified-email.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

const configValues: Record<string, string> = {
  RAZORPAY_WEBHOOK_SECRET: 'whsec_test_razorpay',
  RAZORPAY_KEY_ID: 'rzp_test_key',
  RAZORPAY_KEY_SECRET: 'rzp_test_secret',
};
const config = {
  get: (name: string) => configValues[name],
} as unknown as ConfigService;

describe('Razorpay webhook (HTTP)', () => {
  let app: INestApplication;
  const tx = {
    paymentOrder: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    libraryItem: { upsert: jest.fn() },
    articlePurchase: { findUnique: jest.fn() },
    rental: { create: jest.fn() },
    subscription: { findUnique: jest.fn(), upsert: jest.fn() },
  };
  const prisma = {
    paymentOrder: { findFirst: jest.fn() },
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  };

  beforeAll(async () => {
    const builder = Test.createTestingModule({
      controllers: [PaymentsController],
      providers: [
        PaymentsService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: config },
      ],
    });
    builder.overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true });
    builder.overrideGuard(VerifiedEmailGuard).useValue({ canActivate: () => true });
    const moduleRef = await builder.compile();
    app = moduleRef.createNestApplication({ bodyParser: false });
    app.use('/payments/razorpay/webhook', raw({ type: 'application/json' }));
    app.use(json());
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.paymentOrder.findFirst.mockResolvedValue({
      id: 'local-order',
      amountCents: 1000,
      currency: 'INR',
      sellerId: null,
      payoutMode: 'PLATFORM',
    });
    tx.paymentOrder.findUnique.mockResolvedValue({
      id: 'local-order',
      userId: 'user-1',
      bookId: 'book-1',
      articleId: null,
      kind: 'EBOOK',
      rentalDays: null,
      subscriptionPlan: null,
      amountCents: 1000,
      currency: 'INR',
      status: 'PENDING',
      authorEarningsCents: 0,
    });
    tx.paymentOrder.update.mockResolvedValue({});
    tx.libraryItem.upsert.mockResolvedValue({});
  });

  afterAll(async () => {
    await app.close();
  });

  const payload = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: 'pay_123',
          order_id: 'order_123',
          status: 'captured',
          amount: 1000,
          currency: 'INR',
        },
      },
    },
  });

  it('rejects a webhook with a bad signature and does not fulfill the order', async () => {
    await request(app.getHttpServer())
      .post('/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'not-a-valid-signature')
      .send(payload)
      .expect(401);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('fulfills a paid order when the signature matches', async () => {
    const signature = createHmac('sha256', configValues.RAZORPAY_WEBHOOK_SECRET)
      .update(payload)
      .digest('hex');

    const response = await request(app.getHttpServer())
      .post('/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signature)
      .send(payload)
      .expect(201);

    expect(response.body).toEqual({ received: true });
    expect(tx.paymentOrder.update).toHaveBeenCalledWith({
      where: { id: 'local-order' },
      data: expect.objectContaining({ status: 'PAID', providerPaymentId: 'pay_123' }),
    });
    expect(tx.libraryItem.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_bookId: { userId: 'user-1', bookId: 'book-1' } },
      create: expect.objectContaining({ hasEbook: true }),
    }));
  });
});
