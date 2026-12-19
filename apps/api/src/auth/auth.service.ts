import { ForbiddenException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OAuth2Client, TokenPayload } from 'google-auth-library';
import * as argon2 from 'argon2';
import { DateTime } from 'luxon';
import { PrismaService } from '../prisma/prisma.service';
import { LogoutDto } from './dto/logout.dto';
import { RegisterDto } from './dto/register.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
    const hash = await argon2.hash(dto.password);
    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        passwordHash: hash,
        role: 'CUSTOMER',
      },
    });
    return this.issueTokens(user.id, user.email);
  }

  async validateUser(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user?.passwordHash || user.isBlocked) return null;
    return await argon2.verify(user.passwordHash, password) ? user : null;
  }

  async login(userId: string, email: string) {
    return this.issueTokens(userId, email);
  }

  createGoogleOAuthState(returnTo: string) {
    return this.jwtService.sign(
      { purpose: 'google_oauth', returnTo },
      {
        secret: this.config.get<string>('JWT_REFRESH_SECRET'),
        expiresIn: '10m',
      },
    );
  }

  verifyGoogleOAuthState(state: string) {
    let payload: { purpose: string; returnTo: string };
    try {
      payload = this.jwtService.verify<{ purpose: string; returnTo: string }>(state, {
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
    return payload.returnTo;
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
