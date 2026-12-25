import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { PayoutsService } from './payouts.service';
import { encryptSecret, signConnectState } from './payout-crypto';

describe('PayoutsService', () => {
  const configValues: Record<string, string> = {};
  const config = {
    get: (name: string) => configValues[name],
  } as ConfigService;
  const prisma = {
    userProfile: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      updateMany: jest.fn(),
    },
  } as unknown as PrismaService;
  let service: PayoutsService;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(configValues).forEach((key) => delete configValues[key]);
    service = new PayoutsService(prisma, config);
  });

  it('encrypts saved Razorpay secrets and never returns them from settings', async () => {
    let stored: Record<string, unknown> = {};
    (prisma.userProfile.upsert as jest.Mock).mockImplementation(({ create }) => {
      stored = { ...create };
      return Promise.resolve(stored);
    });
    (prisma.userProfile.findUnique as jest.Mock).mockImplementation(() => Promise.resolve(stored));

    const result = await service.saveRazorpayCredentials('user-1', {
      keyId: 'rzp_test_seller123',
      keySecret: 'super-secret-key',
      webhookSecret: 'webhook-secret-123',
    });

    expect(stored.razorpayKeySecretEnc).toMatch(/^v1:/);
    expect(stored.razorpayKeySecretEnc).not.toContain('super-secret-key');
    expect(stored.razorpayWebhookSecretEnc).toMatch(/^v1:/);
    expect(stored.razorpayWebhookSecretEnc).not.toContain('webhook-secret-123');
    expect(result.razorpay.manual).toMatchObject({
      configured: true,
      keyId: 'rzp_test_seller123',
      hasKeySecret: true,
      hasWebhookSecret: true,
    });
    expect(JSON.stringify(result)).not.toContain('super-secret-key');
    expect(JSON.stringify(result)).not.toContain('rzp_test_seller123_secret');
    expect(result.razorpay.accountId).toBeNull();
  });

  it('rejects a full Stripe secret key and encrypts restricted credentials', async () => {
    await expect(
      service.saveStripeCredentials('user-1', {
        publishableKey: 'pk_test_publish123',
        restrictedKey: 'sk_test_fullsecret123',
        webhookSecret: 'whsec_test_secret123',
      }),
    ).rejects.toThrow('Do not enter a Stripe full secret key.');
    expect(prisma.userProfile.upsert).not.toHaveBeenCalled();

    let stored: Record<string, unknown> = {};
    (prisma.userProfile.upsert as jest.Mock).mockImplementation(({ create }) => {
      stored = { ...create };
      return Promise.resolve(stored);
    });
    (prisma.userProfile.findUnique as jest.Mock).mockImplementation(() => Promise.resolve(stored));

    const result = await service.saveStripeCredentials('user-1', {
      publishableKey: 'pk_test_publish123',
      restrictedKey: 'rk_test_restricted123',
      webhookSecret: 'whsec_test_secret123',
    });

    expect(stored.stripeRestrictedKeyEnc).toMatch(/^v1:/);
    expect(stored.stripeRestrictedKeyEnc).not.toContain('rk_test_restricted123');
    expect(result.stripe.manual).toMatchObject({
      configured: true,
      publishableKey: 'pk_test_publish123',
      hasRestrictedKey: true,
      hasWebhookSecret: true,
    });
    expect(JSON.stringify(result)).not.toContain('rk_test_restricted123');
  });

  it('disconnects a provider and clears its stored connection and credentials', async () => {
    (prisma.userProfile.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.userProfile.findUnique as jest.Mock).mockResolvedValue(null);

    await service.disconnect('user-1', 'razorpay');

    expect(prisma.userProfile.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: expect.objectContaining({
        razorpayAccountId: null,
        razorpayKeyId: null,
        razorpayKeySecretEnc: null,
        razorpayWebhookSecretEnc: null,
      }),
    });
  });

  it('returns a Razorpay Partner OAuth URL when partner credentials are configured', async () => {
    configValues.RAZORPAY_OAUTH_CLIENT_ID = 'partner-client-id';
    configValues.RAZORPAY_OAUTH_CLIENT_SECRET = 'partner-client-secret';
    configValues.API_BASE_URL = 'http://localhost:3000';

    const { url } = await service.startConnect('user-1', 'writer@example.com', 'razorpay');
    const parsed = new URL(url);

    expect(`${parsed.origin}${parsed.pathname}`).toBe('https://auth.razorpay.com/authorize');
    expect(parsed.searchParams.get('client_id')).toBe('partner-client-id');
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('scope')).toBe('read_write');
    expect(parsed.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/payments/payout/connect/razorpay/callback',
    );
    expect(parsed.searchParams.get('state')).toBeTruthy();
  });

  it('exchanges a Razorpay OAuth code on the server and stores encrypted tokens', async () => {
    configValues.RAZORPAY_OAUTH_CLIENT_ID = 'partner-client-id';
    configValues.RAZORPAY_OAUTH_CLIENT_SECRET = 'partner-client-secret';
    configValues.API_BASE_URL = 'http://localhost:3000';
    const state = signConnectState(
      {
        purpose: 'payout_connect',
        provider: 'razorpay',
        userId: 'user-1',
        exp: Date.now() + 60_000,
        nonce: 'test-nonce',
      },
      config,
    );
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        razorpay_account_id: 'acc_SELLER123',
        access_token: 'raw-access-token',
        refresh_token: 'raw-refresh-token',
        expires_in: 3600,
      }),
    } as Response);
    (prisma.userProfile.upsert as jest.Mock).mockResolvedValue({});

    const destination = await service.handleRazorpayCallback({ code: 'auth-code', state });

    expect(destination).toBe('http://localhost:5173/settings?payout=razorpay_connected');
    expect(fetch).toHaveBeenCalledWith(
      'https://auth.razorpay.com/token',
      expect.objectContaining({ method: 'POST' }),
    );
    const call = (prisma.userProfile.upsert as jest.Mock).mock.calls[0][0];
    expect(call.update.razorpayAccountId).toBe('acc_SELLER123');
    expect(call.update.razorpayAccessTokenEnc).toMatch(/^v1:/);
    expect(call.update.razorpayAccessTokenEnc).not.toContain('raw-access-token');
    expect(call.update.razorpayRefreshTokenEnc).not.toContain('raw-refresh-token');
    expect(call.update.razorpayKeyId).toBeNull();
    fetch.mockRestore();
  });

  it('starts Stripe Connect Express onboarding and stores a pending account', async () => {
    configValues.STRIPE_SECRET_KEY = 'sk_test_platform';
    configValues.API_BASE_URL = 'http://localhost:3000';
    (prisma.userProfile.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.userProfile.upsert as jest.Mock).mockResolvedValue({});
    const accountsCreate = jest.fn().mockResolvedValue({ id: 'acct_NEW123' });
    const accountLinksCreate = jest.fn().mockResolvedValue({ url: 'https://connect.stripe.test/setup' });
    jest
      .spyOn(service as unknown as { getStripe: () => unknown }, 'getStripe')
      .mockReturnValue({
        accounts: { create: accountsCreate },
        accountLinks: { create: accountLinksCreate },
      });

    const result = await service.startConnect('user-1', 'writer@example.com', 'stripe');

    expect(result).toEqual({ url: 'https://connect.stripe.test/setup' });
    expect(accountsCreate).toHaveBeenCalledWith(expect.objectContaining({
      type: 'express',
      email: 'writer@example.com',
    }));
    expect(prisma.userProfile.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({
        stripeAccountId: 'acct_NEW123',
        stripeOnboardingComplete: false,
      }),
    }));
    expect(accountLinksCreate).toHaveBeenCalledWith(expect.objectContaining({
      account: 'acct_NEW123',
      type: 'account_onboarding',
    }));
  });
});
