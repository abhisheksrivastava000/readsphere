import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as argon2 from 'argon2';
import { RegisterDto } from './dto/register.dto';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { DateTime } from 'luxon';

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
    if (!user || !user.passwordHash) return null;
    const valid = await argon2.verify(user.passwordHash, password);
    if (!valid) return null;
    return user;
  }

  async login(userId: string, email: string) {
    return this.issueTokens(userId, email);
  }

  /** Refresh token flow */
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { DateTime } from 'luxon';
+import { LogoutDto } from './dto/logout.dto';
@@
   async refresh(refreshDto: RefreshTokenDto) {
@@
   }
+
+  /** Logout – revoke a refresh token */
+  async logout(logoutDto: LogoutDto) {
+    const stored = await this.prisma.refreshToken.findUnique({
+      where: { token: logoutDto.refreshToken },
+    });
+    if (!stored || stored.revoked) {
+      // token already invalid – silently succeed
+      return { success: true };
+    }
+    await this.prisma.refreshToken.update({
+      where: { id: stored.id },
+      data: { revoked: true },
+    });
+    return { success: true };
+  }
*** End of File ***
  private issueTokens(userId: string, email: string) {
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
    // store refresh token
    this.prisma.refreshToken.create({
      data: {
        token: refreshToken,
        userId,
        expiresAt: refreshExpires,
        revoked: false,
      },
    });
    return { accessToken, refreshToken };
  }
}
