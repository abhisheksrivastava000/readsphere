import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OAuth2Client, TokenPayload } from 'google-auth-library';
import * as argon2 from 'argon2';
import { DateTime } from 'luxon';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BookStorageService } from '../storage/book-storage.service';
import { decryptSecret, encryptSecret } from '../payments/payout-crypto';
import { LogoutDto } from './dto/logout.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import {
  EnableTwoFactorDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  VerifyEmailDto,
  VerifyTwoFactorDto,
} from './dto/security.dto';
import { AuthThrottleService } from './auth-throttle.service';
import { MailService } from './mail.service';
import {
  generateBackupCode,
  generateTotpSecret,
  totpAuthUrl,
  verifyTotpCode,
} from './totp';

type UserSecurityRecord = {
  id: string;
  email: string;
  passwordHash: string | null;
  isBlocked: boolean;
  emailVerifiedAt: Date | null;
  totpSecretEnc: string | null;
  totpEnabledAt: Date | null;
  totpBackupCodes: string[];
  failedLoginAttempts: number;
  lockedUntil: Date | null;
};

export type SessionResult = {
  accessToken: string;
  refreshToken: string;
  emailVerified: boolean;
};

export type LoginResult = SessionResult | {
  twoFactorRequired: true;
  challengeToken: string;
};

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly throttle: AuthThrottleService,
    private readonly audit: AuditService,
    private readonly storage: BookStorageService,
  ) {}

  async changePassword(userId: string, dto: ChangePasswordDto, ip?: string) {
    this.throttle.consume(`change-password:${userId}`, 5, 15 * 60 * 1000);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, passwordHash: true },
    });
    if (!user) throw new NotFoundException('Account not found');
    if (user.passwordHash) {
      if (!dto.currentPassword) {
        throw new BadRequestException('Enter your current password.');
      }
      const valid = await argon2.verify(user.passwordHash, dto.currentPassword);
      if (!valid) throw new BadRequestException('Your current password is not correct.');
    }
    const passwordHash = await argon2.hash(dto.newPassword);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
    });
    const keepToken = dto.refreshToken?.trim();
    await this.prisma.refreshToken.updateMany({
      where: {
        userId,
        revoked: false,
        ...(keepToken ? { token: { not: keepToken } } : {}),
      },
      data: { revoked: true },
    });
    await this.audit.record({
      actorId: user.id,
      actorEmail: user.email,
      action: 'account.password_change',
      targetType: 'User',
      targetId: user.id,
      ip,
    });
    return { success: true, message: 'Your password was changed. Other devices were signed out.' };
  }

  async deleteAccount(userId: string, dto: DeleteAccountDto, ip?: string) {
    this.throttle.consume(`delete-account:${userId}`, 5, 15 * 60 * 1000);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        role: true,
        totpSecretEnc: true,
        totpEnabledAt: true,
        totpBackupCodes: true,
      },
    });
    if (!user) throw new NotFoundException('Account not found');
    if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
      throw new ForbiddenException('Admin accounts must be deleted by another admin.');
    }
    if (dto.confirmEmail.trim().toLowerCase() !== user.email.toLowerCase()) {
      throw new BadRequestException('Type your account email to confirm.');
    }
    if (user.passwordHash) {
      const valid = Boolean(dto.password) && await argon2.verify(user.passwordHash, dto.password ?? '');
      if (!valid) throw new BadRequestException('Your password is not correct.');
    }
    if (user.totpEnabledAt) {
      if (!dto.code?.trim()) {
        throw new BadRequestException('Enter your authenticator or backup code.');
      }
      const second = await this.verifySecondFactor(user, dto.code);
      if (!second.valid) throw new BadRequestException('The code is not correct.');
    }

    const [publishedBooks, media, stories, episodes, audioJobs] = await Promise.all([
      this.prisma.studioProject.count({ where: { userId, status: 'PUBLISHED' } }),
      this.prisma.articleMedia.findMany({ where: { ownerId: userId }, select: { storageKey: true } }),
      this.prisma.story.findMany({ where: { userId, storageKey: { not: null } }, select: { storageKey: true } }),
      this.prisma.podcastEpisode.findMany({ where: { podcast: { ownerId: userId } }, select: { storageKey: true } }),
      this.prisma.audioJob.findMany({
        where: { article: { is: { authorId: userId } }, storageKey: { not: null } },
        select: { storageKey: true },
      }),
    ]);
    if (publishedBooks > 0) {
      throw new ConflictException('You have books published in the Store. Contact support to delete this account so we can handle your books.');
    }

    await this.prisma.$transaction(async (transaction) => {
      await transaction.comment.deleteMany({ where: { userId } });
      await transaction.post.deleteMany({ where: { userId } });
      await transaction.articlePurchase.deleteMany({ where: { userId } });
      await transaction.paymentOrder.deleteMany({ where: { userId } });
      await transaction.libraryItem.deleteMany({ where: { userId } });
      await transaction.session.deleteMany({ where: { userId } });
      await transaction.device.deleteMany({ where: { userId } });
      await transaction.refreshToken.deleteMany({ where: { userId } });
      await transaction.userProfile.deleteMany({ where: { userId } });
      await transaction.user.delete({ where: { id: userId } });
    });
    await this.audit.record({
      actorId: null,
      actorEmail: user.email,
      action: 'account.delete',
      targetType: 'User',
      targetId: userId,
      metadata: { via: 'self' },
      ip,
    });

    const keys = [...new Set([
      ...media.map((item) => item.storageKey),
      ...stories.map((item) => item.storageKey),
      ...episodes.map((item) => item.storageKey),
      ...audioJobs.map((item) => item.storageKey),
    ].filter((key): key is string => Boolean(key)))];
    await Promise.all(keys.map((key) => this.storage.remove(key).catch((error: unknown) => {
      this.logger.warn(`Could not remove account file ${key}: ${error instanceof Error ? error.message : 'unknown'}`);
    })));
    return { success: true };
  }

  async register(dto: RegisterDto, ip?: string) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('An account with this email already exists.');
    }
    const hash = await argon2.hash(dto.password);
    let user: { id: string; email: string };
    try {
      user = await this.prisma.user.create({
        data: { email, passwordHash: hash, role: 'CUSTOMER' },
        select: { id: true, email: true },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        throw new ConflictException('An account with this email already exists.');
      }
      throw error;
    }
    const token = await this.issueEmailToken(user.id, 'VERIFY_EMAIL', 24 * 60 * 60 * 1000);
    await this.sendVerificationEmail(user.email, token);
    await this.audit.record({
      actorId: user.id,
      actorEmail: user.email,
      action: 'auth.register',
      targetType: 'User',
      targetId: user.id,
      ip,
    });
    const tokens = await this.issueTokens(user.id, user.email);
    return {
      ...tokens,
      emailVerified: false,
      message: 'We sent a verification link to your email address.',
    };
  }

  async validateUser(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user?.passwordHash || user.isBlocked) return null;
    return (await argon2.verify(user.passwordHash, password)) ? user : null;
  }

  async loginWithPassword(dto: LoginDto, ip?: string): Promise<LoginResult> {
    this.throttle.consume(
      `login:${ip ?? 'unknown'}`,
      this.configNumber('LOGIN_RATE_LIMIT_PER_15_MIN', 15),
      15 * 60 * 1000,
    );
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user?.passwordHash || user.isBlocked) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      throw new HttpException(
        'Too many failed sign-in attempts. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const valid = await argon2.verify(user.passwordHash, dto.password);
    if (!valid) {
      const attempts = user.failedLoginAttempts + 1;
      const lockoutAttempts = this.configNumber('LOGIN_LOCKOUT_ATTEMPTS', 5);
      const lockoutMinutes = this.configNumber('LOGIN_LOCKOUT_MINUTES', 15);
      if (attempts >= lockoutAttempts) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: { failedLoginAttempts: 0, lockedUntil: new Date(now.getTime() + lockoutMinutes * 60 * 1000) },
        });
        await this.audit.record({
          actorId: user.id,
          actorEmail: user.email,
          action: 'auth.login_locked',
          targetType: 'User',
          targetId: user.id,
          ip,
        });
        throw new HttpException(
          'Too many failed sign-in attempts. Try again later.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: attempts },
      });
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.failedLoginAttempts || user.lockedUntil) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
    }
    if (user.totpEnabledAt) {
      return { twoFactorRequired: true, challengeToken: this.signTwoFactorChallenge(user.id) };
    }
    return this.sessionFor(user);
  }

  async verifyTwoFactor(dto: VerifyTwoFactorDto, ip?: string): Promise<SessionResult> {
    this.throttle.consume(
      `2fa:${ip ?? 'unknown'}`,
      this.configNumber('AUTH_RATE_LIMIT_PER_15_MIN', 10),
      15 * 60 * 1000,
    );
    let payload: { sub?: string; purpose?: string };
    try {
      payload = this.jwtService.verify<{ sub?: string; purpose?: string }>(dto.challengeToken, {
        secret: this.config.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Your sign-in code expired. Sign in again.');
    }
    if (payload.purpose !== 'two_factor_challenge' || !payload.sub) {
      throw new UnauthorizedException('Your sign-in code is not valid. Sign in again.');
    }
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.isBlocked) throw new UnauthorizedException('Sign in again.');
    if (!user.totpEnabledAt || !user.totpSecretEnc) {
      throw new BadRequestException('Two-factor authentication is not enabled for this account.');
    }
    const result = await this.verifySecondFactor(user, dto.code);
    if (!result.valid) throw new UnauthorizedException('Invalid authentication code.');
    return this.sessionFor(user);
  }

  async setupTwoFactor(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Sign in to continue.');
    if (user.totpEnabledAt) {
      throw new ConflictException('Two-factor authentication is already on.');
    }
    const secret = generateTotpSecret();
    await this.prisma.user.update({
      where: { id: user.id },
      data: { totpSecretEnc: encryptSecret(secret, this.config) },
    });
    return {
      secret,
      otpauthUrl: totpAuthUrl(user.email, secret),
    };
  }

  async enableTwoFactor(userId: string, dto: EnableTwoFactorDto, ip?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Sign in to continue.');
    if (user.totpEnabledAt) throw new ConflictException('Two-factor authentication is already on.');
    const secret = decryptSecret(user.totpSecretEnc, this.config);
    if (!secret) throw new BadRequestException('Set up two-factor authentication first.');
    if (!verifyTotpCode(secret, dto.code.trim())) {
      throw new UnauthorizedException('Invalid authentication code.');
    }
    const backupCodes = Array.from({ length: 8 }, () => generateBackupCode());
    const hashes = await Promise.all(backupCodes.map((code) => argon2.hash(code)));
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        totpEnabledAt: new Date(),
        totpBackupCodes: hashes,
      },
    });
    await this.audit.record({
      actorId: user.id,
      actorEmail: user.email,
      action: 'auth.2fa_enabled',
      targetType: 'User',
      targetId: user.id,
      ip,
    });
    return { enabled: true, backupCodes };
  }

  async disableTwoFactor(userId: string, dto: EnableTwoFactorDto, ip?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Sign in to continue.');
    if (!user.totpEnabledAt || !user.totpSecretEnc) {
      throw new BadRequestException('Two-factor authentication is not enabled.');
    }
    const result = await this.verifySecondFactor(user, dto.code);
    if (!result.valid) throw new UnauthorizedException('Invalid authentication code.');
    await this.prisma.user.update({
      where: { id: user.id },
      data: { totpEnabledAt: null, totpSecretEnc: null, totpBackupCodes: [] },
    });
    await this.audit.record({
      actorId: user.id,
      actorEmail: user.email,
      action: 'auth.2fa_disabled',
      targetType: 'User',
      targetId: user.id,
      ip,
    });
    return { enabled: false };
  }

  async verifyEmail(dto: VerifyEmailDto, ip?: string) {
    const stored = await this.consumeEmailToken(dto.token, 'VERIFY_EMAIL');
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: stored.userId },
        data: { emailVerifiedAt: now },
      }),
      this.prisma.emailToken.update({
        where: { id: stored.id },
        data: { usedAt: now },
      }),
      this.prisma.emailToken.updateMany({
        where: { userId: stored.userId, purpose: 'VERIFY_EMAIL', usedAt: null },
        data: { usedAt: now },
      }),
    ]);
    await this.audit.record({
      actorId: stored.userId,
      action: 'auth.email_verified',
      targetType: 'User',
      targetId: stored.userId,
      ip,
    });
    return { verified: true, message: 'Your email address is verified.' };
  }

  async resendVerification(userId: string) {
    this.throttle.consume(
      `verify-resend:${userId}`,
      this.configNumber('AUTH_RATE_LIMIT_PER_15_MIN', 10),
      15 * 60 * 1000,
    );
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Sign in to continue.');
    if (user.emailVerifiedAt) {
      return { sent: false, message: 'Your email address is already verified.' };
    }
    const token = await this.issueEmailToken(user.id, 'VERIFY_EMAIL', 24 * 60 * 60 * 1000);
    await this.sendVerificationEmail(user.email, token);
    return { sent: true, message: 'We sent a new verification link to your email address.' };
  }

  async forgotPassword(dto: ForgotPasswordDto, ip?: string) {
    this.throttle.consume(
      `forgot:${ip ?? 'unknown'}`,
      this.configNumber('AUTH_RATE_LIMIT_PER_15_MIN', 10),
      15 * 60 * 1000,
    );
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user?.passwordHash && !user.isBlocked) {
      const token = await this.issueEmailToken(user.id, 'RESET_PASSWORD', 60 * 60 * 1000);
      const link = `${this.webBaseUrl()}/reset-password?token=${encodeURIComponent(token)}`;
      await this.mail.send(
        user.email,
        'Reset your ReadSphere password',
        `Use this link to set a new password. The link expires in 1 hour.\n\n${link}\n\nIf you did not ask for a reset, ignore this email.`,
      );
    }
    return {
      success: true,
      message: 'If an account exists for this email, we sent a reset link.',
    };
  }

  async resetPassword(dto: ResetPasswordDto, ip?: string) {
    this.throttle.consume(
      `reset:${ip ?? 'unknown'}`,
      this.configNumber('AUTH_RATE_LIMIT_PER_15_MIN', 10),
      15 * 60 * 1000,
    );
    const stored = await this.consumeEmailToken(dto.token, 'RESET_PASSWORD');
    const hash = await argon2.hash(dto.password);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: stored.userId },
        data: { passwordHash: hash, failedLoginAttempts: 0, lockedUntil: null },
      }),
      this.prisma.emailToken.update({
        where: { id: stored.id },
        data: { usedAt: now },
      }),
      this.prisma.emailToken.updateMany({
        where: { userId: stored.userId, purpose: 'RESET_PASSWORD', usedAt: null },
        data: { usedAt: now },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: stored.userId, revoked: false },
        data: { revoked: true },
      }),
    ]);
    await this.audit.record({
      actorId: stored.userId,
      action: 'auth.password_reset',
      targetType: 'User',
      targetId: stored.userId,
      ip,
    });
    return { success: true, message: 'Your password was changed. Sign in with the new password.' };
  }

  async login(userId: string, email: string) {
    return this.issueTokens(userId, email);
  }

  createGoogleOAuthState(returnTo: string, client: 'web' | 'mobile' = 'web') {
    return this.jwtService.sign(
      { purpose: 'google_oauth', returnTo, client },
      {
        secret: this.config.get<string>('JWT_REFRESH_SECRET'),
        expiresIn: '10m',
      },
    );
  }

  verifyGoogleOAuthState(state: string) {
    let payload: { purpose?: string; returnTo?: string; client?: string };
    try {
      payload = this.jwtService.verify<{ purpose?: string; returnTo?: string; client?: string }>(state, {
        secret: this.config.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired Google sign-in state');
    }
    if (
      payload.purpose !== 'google_oauth'
      || typeof payload.returnTo !== 'string'
      || !payload.returnTo.startsWith('/')
      || payload.returnTo.startsWith('//')
    ) {
      throw new UnauthorizedException('Invalid Google sign-in state');
    }
    return {
      returnTo: payload.returnTo,
      client: payload.client === 'mobile' ? 'mobile' as const : 'web' as const,
    };
  }

  getGoogleAuthorizationUrl(state: string) {
    const client = this.googleOAuthClient();
    return client.generateAuthUrl({
      access_type: 'online',
      prompt: 'select_account',
      scope: ['openid', 'email', 'profile'],
      state,
    });
  }

  async loginWithGoogle(code: string) {
    const client = this.googleOAuthClient();
    let idToken: string | null | undefined;
    try {
      ({ tokens: { id_token: idToken } } = await client.getToken(code));
    } catch {
      throw new UnauthorizedException('Google authorization code could not be verified');
    }
    if (!idToken) throw new UnauthorizedException('Google did not return an identity token');

    let identity: TokenPayload | undefined;
    try {
      const ticket = await client.verifyIdToken({
        idToken,
        audience: this.config.get<string>('GOOGLE_CLIENT_ID'),
      });
      identity = ticket.getPayload();
    } catch {
      throw new UnauthorizedException('Google identity token could not be verified');
    }
    if (!identity?.email || !identity.email_verified) {
      throw new UnauthorizedException('A verified Google email address is required');
    }

    const email = identity.email.toLowerCase();
    let user = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      include: { profile: true },
    });

    if (!user) {
      user = await this.prisma.user.create({
        data: {
          email,
          role: 'CUSTOMER',
          emailVerifiedAt: new Date(),
          profile: {
            create: {
              name: identity.name,
              avatarUrl: identity.picture,
            },
          },
        },
        include: { profile: true },
      });
    }

    if (user.isBlocked) throw new ForbiddenException('This account has been blocked');
    if (!user.profile) {
      await this.prisma.userProfile.create({
        data: {
          userId: user.id,
          name: identity.name,
          avatarUrl: identity.picture,
        },
      });
    }
    if (!user.emailVerifiedAt) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date() },
      });
    }

    return this.issueTokens(user.id, user.email);
  }

  async refresh(refreshToken: string) {
    let payload: { sub: string; email: string };
    try {
      payload = await this.jwtService.verifyAsync<{ sub: string; email: string }>(refreshToken, {
        secret: this.config.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const stored = await this.prisma.refreshToken.findUnique({
      where: { token: refreshToken },
      include: { user: true },
    });
    if (!stored || stored.revoked || stored.expiresAt <= new Date() || stored.userId !== payload.sub) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (stored.user.isBlocked) {
      throw new ForbiddenException('This account has been blocked');
    }

    const revoked = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revoked: false },
      data: { revoked: true },
    });
    if (!revoked.count) {
      throw new UnauthorizedException('Refresh token has already been used');
    }
    return this.issueTokens(stored.user.id, stored.user.email);
  }

  async logout(dto: LogoutDto) {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { token: dto.refreshToken },
    });
    if (stored && !stored.revoked) {
      await this.prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revoked: true },
      });
    }
    return { success: true };
  }

  private async sessionFor(user: { id: string; email: string; emailVerifiedAt: Date | null }): Promise<SessionResult> {
    const tokens = await this.issueTokens(user.id, user.email);
    return { ...tokens, emailVerified: Boolean(user.emailVerifiedAt) };
  }

  private signTwoFactorChallenge(userId: string) {
    return this.jwtService.sign(
      { sub: userId, purpose: 'two_factor_challenge' },
      { secret: this.config.get<string>('JWT_REFRESH_SECRET'), expiresIn: '5m' },
    );
  }

  private async verifySecondFactor(
    user: Pick<UserSecurityRecord, 'id' | 'totpSecretEnc' | 'totpBackupCodes'>,
    code: string,
  ) {
    const secret = decryptSecret(user.totpSecretEnc, this.config);
    if (secret && verifyTotpCode(secret, code.trim())) {
      return { valid: true, usedBackupCode: false };
    }
    const normalized = this.normalizeBackupCode(code);
    if (!normalized) return { valid: false, usedBackupCode: false };
    for (let index = 0; index < user.totpBackupCodes.length; index += 1) {
      if (await argon2.verify(user.totpBackupCodes[index], normalized)) {
        const remaining = user.totpBackupCodes.filter((_, position) => position !== index);
        await this.prisma.user.update({
          where: { id: user.id },
          data: { totpBackupCodes: remaining },
        });
        return { valid: true, usedBackupCode: true };
      }
    }
    return { valid: false, usedBackupCode: false };
  }

  private normalizeBackupCode(code: string) {
    const compact = code.trim().toUpperCase().replace(/[^A-F0-9]/g, '');
    if (compact.length !== 10) return null;
    return `${compact.slice(0, 5)}-${compact.slice(5)}`;
  }

  private async issueEmailToken(userId: string, purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD', ttlMs: number) {
    const raw = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(raw).digest('hex');
    await this.prisma.emailToken.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: new Date() },
    });
    await this.prisma.emailToken.create({
      data: {
        userId,
        purpose,
        tokenHash,
        expiresAt: new Date(Date.now() + ttlMs),
      },
    });
    return raw;
  }

  private async consumeEmailToken(raw: string, purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD') {
    if (!raw || raw.trim().length < 20) {
      throw new BadRequestException('This link is invalid or has expired.');
    }
    const tokenHash = createHash('sha256').update(raw.trim()).digest('hex');
    const stored = await this.prisma.emailToken.findUnique({ where: { tokenHash } });
    if (
      !stored ||
      stored.purpose !== purpose ||
      stored.usedAt ||
      stored.expiresAt <= new Date()
    ) {
      throw new BadRequestException('This link is invalid or has expired.');
    }
    return stored;
  }

  private async sendVerificationEmail(email: string, token: string) {
    const link = `${this.webBaseUrl()}/verify-email?token=${encodeURIComponent(token)}`;
    await this.mail.send(
      email,
      'Verify your ReadSphere email address',
      `Confirm your email address to unlock buying, renting, and membership.\n\n${link}\n\nThis link expires in 24 hours.`,
    );
  }

  private async issueTokens(userId: string, email: string) {
    const payload = { sub: userId, email };
    const accessToken = this.jwtService.sign(payload, {
      secret: this.config.get<string>('JWT_ACCESS_SECRET'),
      expiresIn: '15m',
    });
    const refreshExpires = DateTime.now().plus({ days: 7 }).toJSDate();
    const refreshToken = this.jwtService.sign(payload, {
      secret: this.config.get<string>('JWT_REFRESH_SECRET'),
      expiresIn: '7d',
    });
    await this.prisma.refreshToken.create({
      data: {
        token: refreshToken,
        userId,
        expiresAt: refreshExpires,
        revoked: false,
      },
    });
    return { accessToken, refreshToken };
  }

  private webBaseUrl() {
    return (this.config.get<string>('WEB_BASE_URL') || 'http://localhost:5173').replace(/\/+$/, '');
  }

  private configNumber(name: string, fallback: number) {
    const value = Number(this.config.get<string>(name));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }

  private googleOAuthClient() {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET');
    const callbackUrl = this.config.get<string>('GOOGLE_CALLBACK_URL');
    if (!clientId || !clientSecret || !callbackUrl) {
      throw new ServiceUnavailableException('Google sign-in is not configured');
    }
    return new OAuth2Client(clientId, clientSecret, callbackUrl);
  }
}
