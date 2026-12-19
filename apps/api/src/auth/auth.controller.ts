import { Controller, Post, Get, Body, UnauthorizedException, ForbiddenException, ServiceUnavailableException, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { LogoutDto } from './dto/logout.dto';

@Controller('auth')
export class AuthController {
  private readonly googleStateCookie = 'readsphere-google-oauth-state';

  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post('register')
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  async login(@Body() dto: LoginDto) {
    const user = await this.authService.validateUser(dto.email, dto.password);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.authService.login(user.id, user.email);
  }

  @Get('google')
  google(@Query('returnTo') returnTo: string | undefined, @Res() response: Response) {
    const state = this.authService.createGoogleOAuthState(this.safeReturnTo(returnTo));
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
        return this.redirectToLogin(response, 'not_configured');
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
    if (oauthError) return this.redirectToLogin(response, 'access_denied');

    const cookieState = request.headers.cookie
      ?.split(';')
      .map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith(`${this.googleStateCookie}=`))
      ?.slice(this.googleStateCookie.length + 1);
    if (!code || !state || !cookieState || !this.statesMatch(state, cookieState)) {
      return this.redirectToLogin(response, 'invalid_state');
    }

    try {
      const returnTo = this.authService.verifyGoogleOAuthState(state);
      const tokens = await this.authService.loginWithGoogle(code);
      const destination = new URL('/login', this.webBaseUrl());
      destination.hash = new URLSearchParams({ ...tokens, returnTo }).toString();
      return response.redirect(destination.toString());
    } catch (error) {
      if (error instanceof ForbiddenException) {
        return this.redirectToLogin(response, 'account_blocked');
      }
      if (error instanceof UnauthorizedException) {
        return this.redirectToLogin(response, 'google_signin_failed');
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

  private redirectToLogin(response: Response, error: string) {
    const destination = new URL('/login', this.webBaseUrl());
    destination.searchParams.set('google_error', error);
    return response.redirect(destination.toString());
  }
}
