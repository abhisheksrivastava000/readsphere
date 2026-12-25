import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { decryptSecret } from './payout-crypto';

export type PayoutProvider = 'RAZORPAY' | 'STRIPE';

export type SellerPaymentKeys = {
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  razorpayWebhookSecret?: string;
  stripePublishableKey?: string;
  stripeRestrictedKey?: string;
  stripeWebhookSecret?: string;
};

export type SellerPayoutProfile = {
  razorpayAccountId: string | null;
  stripeAccountId: string | null;
  stripeOnboardingComplete: boolean | null;
  razorpayKeyId: string | null;
  razorpayKeySecretEnc: string | null;
  razorpayWebhookSecretEnc: string | null;
  razorpayAccessTokenEnc: string | null;
  razorpayRefreshTokenEnc: string | null;
  razorpayTokenExpiresAt: Date | null;
  stripePublishableKey: string | null;
  stripeRestrictedKeyEnc: string | null;
  stripeWebhookSecretEnc: string | null;
};

export const SELLER_PAYOUT_PROFILE_SELECT = {
  razorpayAccountId: true,
  stripeAccountId: true,
  stripeOnboardingComplete: true,
  razorpayKeyId: true,
  razorpayKeySecretEnc: true,
  razorpayWebhookSecretEnc: true,
  razorpayAccessTokenEnc: true,
  razorpayRefreshTokenEnc: true,
  razorpayTokenExpiresAt: true,
  stripePublishableKey: true,
  stripeRestrictedKeyEnc: true,
  stripeWebhookSecretEnc: true,
};

export async function loadSellerPayoutProfile(
  prisma: PrismaService,
  userId: string | null | undefined,
): Promise<SellerPayoutProfile | null> {
  if (!userId) return null;
  return prisma.userProfile.findUnique({
    where: { userId },
    select: SELLER_PAYOUT_PROFILE_SELECT,
  });
}

export function readSellerKeys(
  profile: SellerPayoutProfile | null,
  config: ConfigService,
  provider: PayoutProvider,
): SellerPaymentKeys | null {
  if (!profile) return null;
  if (provider === 'RAZORPAY') {
    const keyId = profile.razorpayKeyId?.trim();
    const keySecret = decryptSecret(profile.razorpayKeySecretEnc, config);
    if (!keyId || !keySecret) return null;
    return {
      razorpayKeyId: keyId,
      razorpayKeySecret: keySecret,
      razorpayWebhookSecret: decryptSecret(profile.razorpayWebhookSecretEnc, config) ?? undefined,
    };
  }
  const restrictedKey = decryptSecret(profile.stripeRestrictedKeyEnc, config);
  if (!restrictedKey) return null;
  return {
    stripePublishableKey: profile.stripePublishableKey?.trim() || undefined,
    stripeRestrictedKey: restrictedKey,
    stripeWebhookSecret: decryptSecret(profile.stripeWebhookSecretEnc, config) ?? undefined,
  };
}
