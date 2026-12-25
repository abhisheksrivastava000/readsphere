-- AlterTable
ALTER TABLE "UserProfile"
    ADD COLUMN "razorpayAccountId" TEXT,
    ADD COLUMN "stripeAccountId" TEXT;

-- AlterTable
ALTER TABLE "PaymentOrder"
    ADD COLUMN "sellerId" TEXT,
    ADD COLUMN "authorEarningsCents" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "platformFeeCents" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "payoutProvider" TEXT,
    ADD COLUMN "payoutAccountId" TEXT,
    ADD COLUMN "payoutMode" TEXT NOT NULL DEFAULT 'PLATFORM';
