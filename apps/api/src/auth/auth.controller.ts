import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { AuthService } from './auth.service';
import { AuthThrottleService } from './auth-throttle.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { LogoutDto } from './dto/logout.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import {
  EnableTwoFactorDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  VerifyEmailDto,
  VerifyTwoFactorDto,
} from './dto/security.dto';

type AuthedRequest = Request & { user: { id: string; email: string } };

@Controller('auth')
export class AuthController {
  private readonly googleStateCookie = 'readsphere-google-oauth-state';

  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
    private readonly throttle: AuthThrottleService,
  ) {}

  @Post('register')
  async register(@Body() dto: RegisterDto, @Req() request: Request) {
    this.throttle.consume(
      `register:${this.clientIp(request)}`,
      this.configNumber('AUTH_RATE_LIMIT_PER_15_MIN', 10),
      15 * 60 * 1000,
    );
    return this.authService.register(dto, this.clientIp(request));
  }

  @Post('login')
  async login(@Body() dto: LoginDto, @Req() request: Request) {
    return this.authService.loginWithPassword(dto, this.clientIp(request));
  }

  @Post('verify-email')
  verifyEmail(@Body() dto: VerifyEmailDto, @Req() request: Request) {
    return this.authService.verifyEmail(dto, this.clientIp(request));
  }

  @UseGuards(JwtAuthGuard)
  @Post('verify-email/resend')
  resendVerification(@Req() request: AuthedRequest) {
    return this.authService.resendVerification(request.user.id);
  }

  @Post('forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto, @Req() request: Request) {
    return this.authService.forgotPassword(dto, this.clientIp(request));
  }

  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto, @Req() request: Request) {
    return this.authService.resetPassword(dto, this.clientIp(request));
  }

  @Post('2fa/verify')
  verifyTwoFactor(@Body() dto: VerifyTwoFactorDto, @Req() request: Request) {
    return this.authService.verifyTwoFactor(dto, this.clientIp(request));
  }

  @UseGuards(JwtAuthGuard)
  @Delete('account')
  deleteAccount(@Req() request: AuthedRequest, @Body() dto: DeleteAccountDto) {
    return this.authService.deleteAccount(request.user.id, dto, this.clientIp(request));
  }

  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  changePassword(@Req() request: AuthedRequest, @Body() dto: ChangePasswordDto) {
    return this.authService.changePassword(request.user.id, dto, this.clientIp(request));
  }

  @UseGuards(JwtAuthGuard)
  @Post('2fa/setup')
  setupTwoFactor(@Req() request: AuthedRequest) {
    return this.authService.setupTwoFactor(request.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('2fa/enable')
  enableTwoFactor(@Req() request: AuthedRequest, @Body() dto: EnableTwoFactorDto) {
    return this.authService.enableTwoFactor(request.user.id, dto, this.clientIp(request));
  }

  @UseGuards(JwtAuthGuard)
  @Post('2fa/disable')
  disableTwoFactor(@Req() request: AuthedRequest, @Body() dto: EnableTwoFactorDto) {
    return this.authService.disableTwoFactor(request.user.id, dto, this.clientIp(request));
  }

  @Get('google')
  google(
    @Query('returnTo') returnTo: string | undefined,
    @Query('client') client: string | undefined,
    @Res() response: Response,
  ) {
    const state = this.authService.createGoogleOAuthState(
      this.safeReturnTo(returnTo),
      client === 'mobile' ? 'mobile' : 'web',
    );
    response.cookie(this.googleStateCookie, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get<string>('GOOGLE_CALLBACK_URL')?.startsWith('https://') ?? false,
      maxAge: 10 * 60 * 1000,
      path: '/auth/google/callback',
    });
    try {
      return response.redirect(this.authService.getGoogleAuthorizationUrl(state));
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        return this.redirectToLogin(response, 'not_configured', client === 'mobile' ? 'mobile' : 'web');
      }
      throw error;
    }
  }

  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oauthError: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    response.clearCookie(this.googleStateCookie, { path: '/auth/google/callback' });
    const stateClient = this.clientFromState(state);
    if (oauthError) return this.redirectToLogin(response, 'access_denied', stateClient);

    const cookieState = request.headers.cookie
      ?.split(';')
      .map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith(`${this.googleStateCookie}=`))
      ?.slice(this.googleStateCookie.length + 1);
    if (!code || !state || !cookieState || !this.statesMatch(state, cookieState)) {
      return this.redirectToLogin(response, 'invalid_state', stateClient);
    }

    try {
      const { returnTo, client } = this.authService.verifyGoogleOAuthState(state);
      const tokens = await this.authService.loginWithGoogle(code);
      const destination = this.loginDestination(client);
      destination.hash = new URLSearchParams({ ...tokens, returnTo }).toString();
      return response.redirect(destination.toString());
    } catch (error) {
      if (error instanceof ForbiddenException) {
        return this.redirectToLogin(response, 'account_blocked', stateClient);
      }
      if (error instanceof UnauthorizedException) {
        return this.redirectToLogin(response, 'google_signin_failed', stateClient);
      }
      throw error;
    }
  }

  @Post('refresh')
  async refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refresh(dto.refreshToken);
  }

  @Post('logout')
  async logout(@Body() dto: LogoutDto) {
    return this.authService.logout(dto);
  }

  private clientIp(request: Request) {
    return request.ip || request.socket?.remoteAddress || 'unknown';
  }

  private configNumber(name: string, fallback: number) {
    const value = Number(this.config.get<string>(name));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }

  private safeReturnTo(returnTo?: string) {
    return typeof returnTo === 'string' && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
  }

  private statesMatch(state: string, cookieState: string) {
    const stateBytes = Buffer.from(state);
    const cookieBytes = Buffer.from(cookieState);
    return stateBytes.length === cookieBytes.length && timingSafeEqual(stateBytes, cookieBytes);
  }

  private webBaseUrl() {
    return this.config.get<string>('WEB_BASE_URL') || 'http://localhost:5173';
  }

  private clientFromState(state: string | undefined): 'web' | 'mobile' {
    if (!state) return 'web';
    try {
      return this.authService.verifyGoogleOAuthState(state).client;
    } catch {
      return 'web';
    }
  }

  private loginDestination(client: 'web' | 'mobile') {
    if (client === 'mobile') return new URL(this.mobileDeepLink());
    return new URL('/login', this.webBaseUrl());
  }

  private mobileDeepLink() {
    const configured = this.config.get<string>('MOBILE_DEEP_LINK_URL') || 'readsphere://auth/callback';
    try {
      const url = new URL(configured);
      return url.toString();
    } catch {
      return 'readsphere://auth/callback';
    }
  }

  private redirectToLogin(response: Response, error: string, client: 'web' | 'mobile' = 'web') {
    const destination = this.loginDestination(client);
    destination.searchParams.set('google_error', error);
    return response.redirect(destination.toString());
  }
}
