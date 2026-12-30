-- Track platform-collected writer payouts and the admin mark-sent action.
ALTER TABLE "PaymentOrder" ADD COLUMN "payoutStatus" TEXT,
ADD COLUMN "payoutMarkedAt" TIMESTAMP(3),
ADD COLUMN "payoutMarkedBy" TEXT,
ADD COLUMN "payoutNote" TEXT;
