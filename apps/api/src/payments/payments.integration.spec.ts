import { INestApplication, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { VerifiedEmailGuard } from '../auth/verified-email.guard';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

describe('Paid action email verification (HTTP)', () => {
  let app: INestApplication;
  const prisma = {
    user: { findUnique: jest.fn() },
  };
  const payments = {
    createRazorpayOrder: jest.fn(),
    createStripeSession: jest.fn(),
    getOptionsForCheckout: jest.fn(),
  };

  beforeAll(async () => {
    const builder = Test.createTestingModule({
      controllers: [PaymentsController],
      providers: [
        { provide: PaymentsService, useValue: payments },
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: { get: () => undefined } },
        VerifiedEmailGuard,
      ],
    });
    builder.overrideGuard(JwtAuthGuard).useValue({
      canActivate: (context: { switchToHttp: () => { getRequest: () => Record<string, unknown> } }) => {
        const req = context.switchToHttp().getRequest();
        const userId = req.headers && (req.headers as Record<string, string>)['x-test-user'];
        if (!userId) throw new UnauthorizedException();
        req.user = { id: userId, email: 'reader@example.com' };
        return true;
      },
    });
    const moduleRef = await builder.compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('blocks an unverified account from creating a Razorpay order', async () => {
    prisma.user.findUnique.mockResolvedValue({ emailVerifiedAt: null, isBlocked: false });

    const response = await request(app.getHttpServer())
      .post('/payments/razorpay/orders')
      .set('x-test-user', 'user-unverified')
      .send({ bookId: 'book-1' })
      .expect(403);

    expect(response.body.message).toContain('Verify your email address');
    expect(payments.createRazorpayOrder).not.toHaveBeenCalled();
  });

  it('allows a verified account to start checkout', async () => {
    prisma.user.findUnique.mockResolvedValue({ emailVerifiedAt: new Date(), isBlocked: false });
    payments.createStripeSession.mockResolvedValue({ url: 'https://checkout.stripe.test/session' });

    const response = await request(app.getHttpServer())
      .post('/payments/stripe/sessions')
      .set('x-test-user', 'user-verified')
      .send({ bookId: 'book-1' })
      .expect(201);

    expect(response.body).toEqual({ url: 'https://checkout.stripe.test/session' });
  });

  it('requires a signed-in user', async () => {
    await request(app.getHttpServer())
      .post('/payments/razorpay/orders')
      .send({ bookId: 'book-1' })
      .expect(401);
  });
});
