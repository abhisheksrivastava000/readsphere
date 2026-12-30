-- Record refunds on payment orders and let admins filter them.
ALTER TABLE "PaymentOrder" ADD COLUMN "refundStatus" TEXT NOT NULL DEFAULT 'NONE',
ADD COLUMN "refundedAt" TIMESTAMP(3),
ADD COLUMN "refundedBy" TEXT,
ADD COLUMN "refundNote" TEXT;

CREATE INDEX "PaymentOrder_refundStatus_idx" ON "PaymentOrder"("refundStatus");
