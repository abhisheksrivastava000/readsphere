import { ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { encryptSecret } from '../payments/payout-crypto';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthThrottleService } from './auth-throttle.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { MailService } from './mail.service';
import { generateTotpCode } from './totp';

const configValues: Record<string, string> = {
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
  WEB_BASE_URL: 'http://localhost:5173',
  LOGIN_LOCKOUT_ATTEMPTS: '5',
  LOGIN_LOCKOUT_MINUTES: '15',
  GOOGLE_CLIENT_ID: 'google-client-id',
  GOOGLE_CLIENT_SECRET: 'google-client-secret',
  GOOGLE_CALLBACK_URL: 'http://localhost:3000/auth/google/callback',
  MOBILE_DEEP_LINK_URL: 'readsphere://auth/callback',
};
const config = {
  get: (name: string) => configValues[name],
} as unknown as ConfigService;

describe('Auth security routes (HTTP)', () => {
  let app: INestApplication;
  let throttle: AuthThrottleService;
  const mail = { send: jest.fn().mockResolvedValue(true) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const storage = { remove: jest.fn().mockResolvedValue(undefined) };
  const tx = {
    comment: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    post: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    articlePurchase: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    paymentOrder: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    libraryItem: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    session: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    device: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    refreshToken: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    userProfile: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    user: { delete: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    emailToken: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      create: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
    refreshToken: {
      create: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    studioProject: { count: jest.fn().mockResolvedValue(0) },
    articleMedia: { findMany: jest.fn().mockResolvedValue([]) },
    story: { findMany: jest.fn().mockResolvedValue([]) },
    podcastEpisode: { findMany: jest.fn().mockResolvedValue([]) },
    audioJob: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn(async (operations: unknown) => {
      if (typeof operations === 'function') return (operations as (client: typeof tx) => unknown)(tx);
      if (Array.isArray(operations)) return Promise.all(operations);
      return undefined;
    }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        AuthService,
        { provide: AuthThrottleService, useValue: new AuthThrottleService() },
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: new JwtService() },
        { provide: ConfigService, useValue: config },
        { provide: MailService, useValue: mail },
        { provide: AuditService, useValue: audit },
        { provide: BookStorageService, useValue: storage },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: (context: ExecutionContext) => { context.switchToHttp().getRequest().user = { id: 'user-1', email: 'reader@example.com' }; return true; } })
      .compile();
    throttle = moduleRef.get(AuthThrottleService);
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    throttle.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  it('registers an unverified account and sends a verification email', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'user-1', email: 'new@example.com' });

    const response = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: 'New@Example.com', password: 'a-strong-password' })
      .expect(201);

    expect(response.body).toMatchObject({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      emailVerified: false,
    });
    expect(prisma.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ email: 'new@example.com' }),
    }));
    expect(mail.send).toHaveBeenCalledWith(
      'new@example.com',
      expect.any(String),
      expect.stringContaining('/verify-email?token='),
    );
  });

  it('returns a two-factor challenge and then issues tokens for a valid code', async () => {
    const passwordHash = await argon2.hash('a-strong-password');
    const secret = 'JBSWY3DPEHPK3PXP';
    const user = {
      id: 'user-2fa',
      email: 'two@example.com',
      passwordHash,
      isBlocked: false,
      emailVerifiedAt: new Date(),
      totpEnabledAt: new Date(),
      totpSecretEnc: encryptSecret(secret, config),
      totpBackupCodes: [],
      failedLoginAttempts: 0,
      lockedUntil: null,
    };
    prisma.user.findUnique.mockResolvedValue(user);

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'two@example.com', password: 'a-strong-password' })
      .expect(201);
    expect(login.body).toMatchObject({ twoFactorRequired: true, challengeToken: expect.any(String) });
    expect(login.body.accessToken).toBeUndefined();

    const verify = await request(app.getHttpServer())
      .post('/auth/2fa/verify')
      .send({ challengeToken: login.body.challengeToken, code: generateTotpCode(secret) })
      .expect(201);
    expect(verify.body).toMatchObject({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      emailVerified: true,
    });
  });

  it('locks an account after repeated failed sign-ins', async () => {
    const passwordHash = await argon2.hash('a-strong-password');
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-lock',
      email: 'lock@example.com',
      passwordHash,
      isBlocked: false,
      emailVerifiedAt: new Date(),
      totpEnabledAt: null,
      totpSecretEnc: null,
      totpBackupCodes: [],
      failedLoginAttempts: 4,
      lockedUntil: null,
    });

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'lock@example.com', password: 'wrong-password' })
      .expect(429);

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-lock' },
      data: expect.objectContaining({ failedLoginAttempts: 0, lockedUntil: expect.any(Date) }),
    });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.login_locked' }));
  });

  it('sends a reset link only when the account exists and keeps the same response', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce({ id: 'user-1', email: 'known@example.com', passwordHash: 'hash', isBlocked: false })
      .mockResolvedValueOnce(null);

    const known = await request(app.getHttpServer())
      .post('/auth/forgot-password')
      .send({ email: 'known@example.com' })
      .expect(201);
    const unknown = await request(app.getHttpServer())
      .post('/auth/forgot-password')
      .send({ email: 'missing@example.com' })
      .expect(201);

    expect(known.body).toEqual(unknown.body);
    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(mail.send).toHaveBeenCalledWith(
      'known@example.com',
      expect.any(String),
      expect.stringContaining('/reset-password?token='),
    );
  });

  it('resets the password with a valid token and revokes refresh tokens', async () => {
    prisma.emailToken.findUnique.mockResolvedValue({
      id: 'token-1',
      userId: 'user-1',
      purpose: 'RESET_PASSWORD',
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });

    await request(app.getHttpServer())
      .post('/auth/reset-password')
      .send({ token: 'a'.repeat(64), password: 'a-new-strong-password' })
      .expect(201);

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: expect.objectContaining({ passwordHash: expect.any(String), failedLoginAttempts: 0, lockedUntil: null }),
    });
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revoked: false },
      data: { revoked: true },
    });
  });

  it('rejects an expired or reused verification token', async () => {
    prisma.emailToken.findUnique.mockResolvedValue({
      id: 'token-2',
      userId: 'user-1',
      purpose: 'VERIFY_EMAIL',
      usedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    await request(app.getHttpServer())
      .post('/auth/verify-email')
      .send({ token: 'b'.repeat(64) })
      .expect(400);
  });

  it('keeps the sign-in client in the Google OAuth state', () => {
    const auth = app.get(AuthService);
    const state = auth.createGoogleOAuthState('/space', 'mobile');
    expect(auth.verifyGoogleOAuthState(state)).toEqual({ returnTo: '/space', client: 'mobile' });
    const webState = auth.createGoogleOAuthState('/');
    expect(auth.verifyGoogleOAuthState(webState)).toEqual({ returnTo: '/', client: 'web' });
  });

  it('returns mobile Google sign-in tokens through the app deep link', async () => {
    const auth = app.get(AuthService);
    const agent = request.agent(app.getHttpServer());
    const start = await agent.get('/auth/google?client=mobile').expect(302);
    const state = new URL(start.headers.location).searchParams.get('state');
    expect(state).toBeTruthy();
    const loginWithGoogle = jest.spyOn(auth, 'loginWithGoogle').mockResolvedValue({
      accessToken: 'app-access',
      refreshToken: 'app-refresh',
    });

    const callback = await agent
      .get(`/auth/google/callback?code=abc&state=${encodeURIComponent(state as string)}`)
      .expect(302);

    expect(callback.headers.location.startsWith('readsphere://auth/callback#')).toBe(true);
    const params = new URLSearchParams(callback.headers.location.split('#')[1]);
    expect(params.get('accessToken')).toBe('app-access');
    expect(params.get('refreshToken')).toBe('app-refresh');
    expect(params.get('returnTo')).toBe('/');
    loginWithGoogle.mockRestore();
  });

  it('returns mobile Google sign-in errors to the app deep link', async () => {
    const auth = app.get(AuthService);
    const state = auth.createGoogleOAuthState('/', 'mobile');
    const response = await request(app.getHttpServer())
      .get(`/auth/google/callback?error=access_denied&state=${encodeURIComponent(state)}`)
      .expect(302);
    expect(response.headers.location).toBe('readsphere://auth/callback?google_error=access_denied');
  });

  it('changes the password and signs out other sessions', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'reader@example.com',
      passwordHash: await argon2.hash('old-strong-password'),
    });

    const response = await request(app.getHttpServer())
      .post('/auth/change-password')
      .send({ currentPassword: 'old-strong-password', newPassword: 'new-strong-password', refreshToken: 'keep-session' })
      .expect(201);

    expect(response.body).toEqual({ success: true, message: expect.stringContaining('Other devices were signed out') });
    const update = prisma.user.update.mock.calls[0][0];
    expect(await argon2.verify(update.data.passwordHash, 'new-strong-password')).toBe(true);
    expect(update.data).toMatchObject({ failedLoginAttempts: 0, lockedUntil: null });
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revoked: false, token: { not: 'keep-session' } },
      data: { revoked: true },
    });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'account.password_change', targetId: 'user-1' }));
  });

  it('rejects a wrong current password', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'reader@example.com',
      passwordHash: await argon2.hash('old-strong-password'),
    });

    await request(app.getHttpServer())
      .post('/auth/change-password')
      .send({ currentPassword: 'wrong-password', newPassword: 'new-strong-password' })
      .expect(400);

    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it('lets a Google-only account set a password without a current password', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'reader@example.com',
      passwordHash: null,
    });

    await request(app.getHttpServer())
      .post('/auth/change-password')
      .send({ newPassword: 'new-strong-password' })
      .expect(201);

    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'user-1' } }));
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revoked: false },
      data: { revoked: true },
    });
  });

  it('deletes the signed-in account and removes stored files', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'reader@example.com',
      passwordHash: await argon2.hash('a-strong-password'),
      role: 'CUSTOMER',
      totpSecretEnc: null,
      totpEnabledAt: null,
      totpBackupCodes: [],
    });
    prisma.studioProject.count.mockResolvedValue(0);
    prisma.articleMedia.findMany.mockResolvedValue([{ storageKey: 'space/media-1.png' }]);
    prisma.story.findMany.mockResolvedValue([{ storageKey: 'stories/story-1.jpg' }]);
    prisma.podcastEpisode.findMany.mockResolvedValue([{ storageKey: 'podcasts/episode-1.mp3' }]);
    prisma.audioJob.findMany.mockResolvedValue([{ storageKey: 'audio/articles/job-1.mp3' }]);

    const response = await request(app.getHttpServer())
      .delete('/auth/account')
      .send({ confirmEmail: 'Reader@Example.com', password: 'a-strong-password' })
      .expect(200);

    expect(response.body).toEqual({ success: true });
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: 'user-1' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({
      action: 'account.delete',
      targetId: 'user-1',
    }));
    expect(storage.remove).toHaveBeenCalledWith('space/media-1.png');
    expect(storage.remove).toHaveBeenCalledWith('stories/story-1.jpg');
    expect(storage.remove).toHaveBeenCalledWith('podcasts/episode-1.mp3');
    expect(storage.remove).toHaveBeenCalledWith('audio/articles/job-1.mp3');
  });

  it('rejects a wrong password and keeps the account', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'reader@example.com',
      passwordHash: await argon2.hash('a-strong-password'),
      role: 'CUSTOMER',
      totpSecretEnc: null,
      totpEnabledAt: null,
      totpBackupCodes: [],
    });

    await request(app.getHttpServer())
      .delete('/auth/account')
      .send({ confirmEmail: 'reader@example.com', password: 'wrong-password' })
      .expect(400);

    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it('blocks self deletion when the writer has published books', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'reader@example.com',
      passwordHash: null,
      role: 'CUSTOMER',
      totpSecretEnc: null,
      totpEnabledAt: null,
      totpBackupCodes: [],
    });
    prisma.studioProject.count.mockResolvedValue(1);
    prisma.articleMedia.findMany.mockResolvedValue([]);
    prisma.story.findMany.mockResolvedValue([]);
    prisma.podcastEpisode.findMany.mockResolvedValue([]);
    prisma.audioJob.findMany.mockResolvedValue([]);

    const response = await request(app.getHttpServer())
      .delete('/auth/account')
      .send({ confirmEmail: 'reader@example.com' })
      .expect(409);

    expect(response.body.message).toContain('published in the Store');
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it('rate limits repeat registration attempts', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'user-rate', email: 'rate@example.com' });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: `rate${attempt}@example.com`, password: 'a-strong-password' })
        .expect(201);
    }
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: 'rate-over@example.com', password: 'a-strong-password' })
      .expect(429);
  });
});
