import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { PrismaService } from '../prisma/prisma.service';
import { SaveRazorpayCredentialsDto, SaveStripeCredentialsDto } from './dto/payout.dto';
import { encryptSecret, signConnectState, verifyConnectState } from './payout-crypto';
import { loadSellerPayoutProfile, type PayoutProvider } from './seller-payouts';

const RAZORPAY_KEY_ID_PATTERN = /^rzp_(live|test)_[A-Za-z0-9]{4,}$/;
const RAZORPAY_ACCOUNT_ID_PATTERN = /^acc_[A-Za-z0-9]{4,}$/;
const STRIPE_PUBLISHABLE_KEY_PATTERN = /^pk_(live|test)_[A-Za-z0-9]{6,}$/;
const STRIPE_RESTRICTED_KEY_PATTERN = /^rk_(live|test)_[A-Za-z0-9]{6,}$/;
const STRIPE_WEBHOOK_SECRET_PATTERN = /^whsec_[A-Za-z0-9_]{6,}$/;

type RazorpayTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  razorpay_account_id?: string;
  error?: { description?: string } | string;
};

@Injectable()
export class PayoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async getSettings(userId: string) {
    const profile = await loadSellerPayoutProfile(this.prisma, userId);
    const razorpayConnected = Boolean(profile?.razorpayAccountId);
    const razorpayManual = Boolean(
      profile?.razorpayKeyId &&
        profile?.razorpayKeySecretEnc &&
        profile?.razorpayWebhookSecretEnc,
    );
    const stripePending = Boolean(
      profile?.stripeAccountId && profile.stripeOnboardingComplete === false,
    );
    const stripeConnected = Boolean(profile?.stripeAccountId && !stripePending);
    const stripeManual = Boolean(
      profile?.stripePublishableKey &&
        profile?.stripeRestrictedKeyEnc &&
        profile?.stripeWebhookSecretEnc,
    );
    return {
      razorpay: {
        connected: razorpayConnected,
        accountId: profile?.razorpayAccountId ?? null,
        manual: {
          configured: razorpayManual,
          keyId: profile?.razorpayKeyId ?? null,
          hasKeySecret: Boolean(profile?.razorpayKeySecretEnc),
          hasWebhookSecret: Boolean(profile?.razorpayWebhookSecretEnc),
        },
        connectAvailable: this.razorpayConnectAvailable(),
      },
      stripe: {
        connected: stripeConnected,
        pending: stripePending,
        accountId: profile?.stripeAccountId ?? null,
        manual: {
          configured: stripeManual,
          publishableKey: profile?.stripePublishableKey ?? null,
          hasRestrictedKey: Boolean(profile?.stripeRestrictedKeyEnc),
          hasWebhookSecret: Boolean(profile?.stripeWebhookSecretEnc),
        },
        connectAvailable: Boolean(this.config.get<string>('STRIPE_SECRET_KEY')),
      },
    };
  }

  async saveRazorpayCredentials(userId: string, dto: SaveRazorpayCredentialsDto) {
    const keyId = dto.keyId.trim();
    const keySecret = dto.keySecret.trim();
    const webhookSecret = dto.webhookSecret.trim();
    if (!RAZORPAY_KEY_ID_PATTERN.test(keyId)) {
      throw new BadRequestException('Razorpay Key ID must start with rzp_live_ or rzp_test_.');
    }
    if (keySecret.length < 8) {
      throw new BadRequestException('Enter your Razorpay Key Secret.');
    }
    if (webhookSecret.length < 6) {
      throw new BadRequestException('Enter your Razorpay Webhook Secret.');
    }
    const data = {
      razorpayKeyId: keyId,
      razorpayKeySecretEnc: encryptSecret(keySecret, this.config),
      razorpayWebhookSecretEnc: encryptSecret(webhookSecret, this.config),
      razorpayAccountId: null,
      razorpayAccessTokenEnc: null,
      razorpayRefreshTokenEnc: null,
      razorpayTokenExpiresAt: null,
    };
    await this.prisma.userProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return this.getSettings(userId);
  }

  async saveStripeCredentials(userId: string, dto: SaveStripeCredentialsDto) {
    const publishableKey = dto.publishableKey.trim();
    const restrictedKey = dto.restrictedKey.trim();
    const webhookSecret = dto.webhookSecret.trim();
    if (restrictedKey.startsWith('sk_')) {
      throw new BadRequestException(
        'Do not enter a Stripe full secret key. Use a restricted key that starts with rk_live_ or rk_test_.',
      );
    }
    if (!STRIPE_PUBLISHABLE_KEY_PATTERN.test(publishableKey)) {
      throw new BadRequestException('Stripe publishable key must start with pk_live_ or pk_test_.');
    }
    if (!STRIPE_RESTRICTED_KEY_PATTERN.test(restrictedKey)) {
      throw new BadRequestException(
        'Use a Stripe restricted key that starts with rk_live_ or rk_test_. Do not enter a full secret key.',
      );
    }
    if (!STRIPE_WEBHOOK_SECRET_PATTERN.test(webhookSecret)) {
      throw new BadRequestException('Stripe webhook signing secret must start with whsec_.');
    }
    const data = {
      stripePublishableKey: publishableKey,
      stripeRestrictedKeyEnc: encryptSecret(restrictedKey, this.config),
      stripeWebhookSecretEnc: encryptSecret(webhookSecret, this.config),
      stripeAccountId: null,
      stripeOnboardingComplete: null,
    };
    await this.prisma.userProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return this.getSettings(userId);
  }

  async disconnect(userId: string, provider: string) {
    const normalized = this.parseProvider(provider);
    const data =
      normalized === 'RAZORPAY'
        ? {
            razorpayAccountId: null,
            razorpayKeyId: null,
            razorpayKeySecretEnc: null,
            razorpayWebhookSecretEnc: null,
            razorpayAccessTokenEnc: null,
            razorpayRefreshTokenEnc: null,
            razorpayTokenExpiresAt: null,
          }
        : {
            stripeAccountId: null,
            stripeOnboardingComplete: null,
            stripePublishableKey: null,
            stripeRestrictedKeyEnc: null,
            stripeWebhookSecretEnc: null,
          };
    await this.prisma.userProfile.updateMany({ where: { userId }, data });
    return this.getSettings(userId);
  }

  async startConnect(userId: string, email: string, provider: string) {
    const normalized = this.parseProvider(provider);
    if (normalized === 'RAZORPAY') return this.startRazorpayConnect(userId);
    return this.startStripeConnect(userId, email);
  }

  async handleRazorpayCallback(query: {
    code?: string;
    state?: string;
    error?: string;
  }) {
    const webBase = this.webBaseUrl();
    const failed = `${webBase}/settings?payout=razorpay_failed`;
    if (query.error) return `${webBase}/settings?payout=razorpay_cancelled`;
    const state = verifyConnectState(query.state, this.config);
    if (!state || state.provider !== 'razorpay' || !query.code) return failed;
    const clientId = this.config.get<string>('RAZORPAY_OAUTH_CLIENT_ID');
    const clientSecret = this.config.get<string>('RAZORPAY_OAUTH_CLIENT_SECRET');
    if (!clientId || !clientSecret) {
      return `${webBase}/settings?payout=razorpay_unavailable`;
    }
    try {
      const body: Record<string, string> = {
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        redirect_uri: this.razorpayRedirectUri(),
        code: query.code,
      };
      const mode = this.config.get<string>('RAZORPAY_OAUTH_MODE')?.trim();
      if (mode) body.mode = mode;
      const response = await fetch('https://auth.razorpay.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = (await response.json().catch(() => ({}))) as RazorpayTokenResponse;
      const accountId = result.razorpay_account_id?.trim();
      if (!response.ok || !accountId || !RAZORPAY_ACCOUNT_ID_PATTERN.test(accountId)) {
        return failed;
      }
      const expiresAt =
        typeof result.expires_in === 'number' && result.expires_in > 0
          ? new Date(Date.now() + result.expires_in * 1000)
          : null;
      const data = {
        razorpayAccountId: accountId,
        razorpayKeyId: null,
        razorpayKeySecretEnc: null,
        razorpayWebhookSecretEnc: null,
        razorpayAccessTokenEnc: result.access_token
          ? encryptSecret(result.access_token, this.config)
          : null,
        razorpayRefreshTokenEnc: result.refresh_token
          ? encryptSecret(result.refresh_token, this.config)
          : null,
        razorpayTokenExpiresAt: expiresAt,
      };
      await this.prisma.userProfile.upsert({
        where: { userId: state.userId },
        create: { userId: state.userId, ...data },
        update: data,
      });
      return `${webBase}/settings?payout=razorpay_connected`;
    } catch {
      return failed;
    }
  }

  async handleStripeReturn(stateString: string | undefined) {
    const webBase = this.webBaseUrl();
    const failed = `${webBase}/settings?payout=stripe_failed`;
    const state = verifyConnectState(stateString, this.config);
    if (!state || state.provider !== 'stripe' || !state.accountId) return failed;
    try {
      const stripe = this.getStripe();
      const account = await stripe.accounts.retrieve(state.accountId);
      if (!account.details_submitted) {
        return `${webBase}/settings?payout=stripe_pending`;
      }
      await this.prisma.userProfile.updateMany({
        where: { userId: state.userId },
        data: {
          stripeAccountId: state.accountId,
          stripeOnboardingComplete: true,
          stripePublishableKey: null,
          stripeRestrictedKeyEnc: null,
          stripeWebhookSecretEnc: null,
        },
      });
      return `${webBase}/settings?payout=stripe_connected`;
    } catch {
      return failed;
    }
  }

  async handleStripeRefresh(stateString: string | undefined) {
    const webBase = this.webBaseUrl();
    const failed = `${webBase}/settings?payout=stripe_failed`;
    const state = verifyConnectState(stateString, this.config);
    if (!state || state.provider !== 'stripe' || !state.accountId) return failed;
    try {
      const link = await this.createStripeOnboardingLink(
        state.accountId,
        this.signState(state),
      );
      return link;
    } catch {
      return failed;
    }
  }

  private async startRazorpayConnect(userId: string) {
    if (!this.razorpayConnectAvailable()) {
      throw new ServiceUnavailableException(
        'Razorpay account connection is not configured. Add Razorpay Partner OAuth client credentials on the server, or enter your own Razorpay credentials.',
      );
    }
    const state = signConnectState(
      {
        purpose: 'payout_connect',
        provider: 'razorpay',
        userId,
        exp: Date.now() + 10 * 60 * 1000,
        nonce: this.nonce(),
      },
      this.config,
    );
    const params = new URLSearchParams({
      client_id: this.config.get<string>('RAZORPAY_OAUTH_CLIENT_ID') || '',
      response_type: 'code',
      redirect_uri: this.razorpayRedirectUri(),
      scope: 'read_write',
      state,
    });
    return { url: `https://auth.razorpay.com/authorize?${params.toString()}` };
  }

  private async startStripeConnect(userId: string, email: string) {
    if (!this.config.get<string>('STRIPE_SECRET_KEY')) {
      throw new ServiceUnavailableException(
        'Stripe account connection is not configured. Add the site Stripe platform keys on the server, or enter your own Stripe credentials.',
      );
    }
    const profile = await loadSellerPayoutProfile(this.prisma, userId);
    if (
      profile?.stripeAccountId &&
      profile.stripeOnboardingComplete !== false
    ) {
      throw new BadRequestException(
        'Stripe is already connected. Disconnect it first to connect another account.',
      );
    }
    const stripe = this.getStripe();
    let accountId = profile?.stripeOnboardingComplete === false
      ? profile.stripeAccountId?.trim()
      : undefined;
    try {
      if (!accountId) {
        const account = await stripe.accounts.create({
          type: 'express',
          email,
          metadata: { userId },
        });
        accountId = account.id;
      }
      await this.prisma.userProfile.upsert({
        where: { userId },
        create: {
          userId,
          stripeAccountId: accountId,
          stripeOnboardingComplete: false,
        },
        update: {
          stripeAccountId: accountId,
          stripeOnboardingComplete: false,
          stripePublishableKey: null,
          stripeRestrictedKeyEnc: null,
          stripeWebhookSecretEnc: null,
        },
      });
      const state = signConnectState(
        {
          purpose: 'payout_connect',
          provider: 'stripe',
          userId,
          accountId,
          exp: Date.now() + 30 * 60 * 1000,
          nonce: this.nonce(),
        },
        this.config,
      );
      const url = await this.createStripeOnboardingLink(accountId, state);
      return { url };
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ServiceUnavailableException) {
        throw error;
      }
      throw new ServiceUnavailableException(
        error instanceof Error && error.message
          ? error.message
          : 'Stripe could not start account onboarding.',
      );
    }
  }

  private async createStripeOnboardingLink(accountId: string, state: string) {
    const apiBase = this.apiBaseUrl();
    const stripe = this.getStripe();
    const link = await stripe.accountLinks.create({
      account: accountId,
      type: 'account_onboarding',
      refresh_url: `${apiBase}/payments/payout/connect/stripe/refresh?state=${encodeURIComponent(state)}`,
      return_url: `${apiBase}/payments/payout/connect/stripe/return?state=${encodeURIComponent(state)}`,
    });
    if (!link.url) {
      throw new ServiceUnavailableException('Stripe did not return an onboarding link.');
    }
    return link.url;
  }

  private signState(state: NonNullable<ReturnType<typeof verifyConnectState>>) {
    return signConnectState(state, this.config);
  }

  private getStripe() {
    const key = this.config.get<string>('STRIPE_SECRET_KEY');
    if (!key) throw new ServiceUnavailableException('Stripe is not configured.');
    return new Stripe(key);
  }

  private razorpayConnectAvailable() {
    return Boolean(
      this.config.get<string>('RAZORPAY_OAUTH_CLIENT_ID') &&
        this.config.get<string>('RAZORPAY_OAUTH_CLIENT_SECRET'),
    );
  }

  private razorpayRedirectUri() {
    const configured = this.config.get<string>('RAZORPAY_OAUTH_REDIRECT_URI')?.trim();
    if (configured) return configured;
    return `${this.apiBaseUrl()}/payments/payout/connect/razorpay/callback`;
  }

  private apiBaseUrl() {
    return (
      this.config.get<string>('API_BASE_URL') || 'http://localhost:3000'
    ).replace(/\/+$/, '');
  }

  private webBaseUrl() {
    return (
      this.config.get<string>('WEB_BASE_URL') || 'http://localhost:5173'
    ).replace(/\/+$/, '');
  }

  private parseProvider(provider: string): PayoutProvider {
    const normalized = provider.trim().toUpperCase();
    if (normalized !== 'RAZORPAY' && normalized !== 'STRIPE') {
      throw new BadRequestException('Choose Razorpay or Stripe.');
    }
    return normalized;
  }

  private nonce() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}
