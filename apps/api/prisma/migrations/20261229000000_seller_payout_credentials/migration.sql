-- AlterTable
ALTER TABLE "UserProfile"
    ADD COLUMN "stripeOnboardingComplete" BOOLEAN,
    ADD COLUMN "razorpayKeyId" TEXT,
    ADD COLUMN "razorpayKeySecretEnc" TEXT,
    ADD COLUMN "razorpayWebhookSecretEnc" TEXT,
    ADD COLUMN "razorpayAccessTokenEnc" TEXT,
    ADD COLUMN "razorpayRefreshTokenEnc" TEXT,
    ADD COLUMN "razorpayTokenExpiresAt" TIMESTAMP(3),
    ADD COLUMN "stripePublishableKey" TEXT,
    ADD COLUMN "stripeRestrictedKeyEnc" TEXT,
    ADD COLUMN "stripeWebhookSecretEnc" TEXT;
