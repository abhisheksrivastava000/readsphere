-- AlterTable
ALTER TABLE "Article"
    ADD COLUMN "priceCents" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD';

-- AlterTable
ALTER TABLE "PaymentOrder"
    ADD COLUMN "articleId" TEXT;

-- CreateTable
CREATE TABLE "ArticlePurchase" (
    "id" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "paymentOrderId" TEXT,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "authorEarningsCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArticlePurchase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ArticlePurchase_paymentOrderId_key" ON "ArticlePurchase"("paymentOrderId");
CREATE UNIQUE INDEX "ArticlePurchase_articleId_userId_key" ON "ArticlePurchase"("articleId", "userId");
CREATE INDEX "ArticlePurchase_userId_createdAt_idx" ON "ArticlePurchase"("userId", "createdAt");
CREATE INDEX "PaymentOrder_articleId_idx" ON "PaymentOrder"("articleId");

-- AddForeignKey
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_articleId_fkey"
FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ArticlePurchase" ADD CONSTRAINT "ArticlePurchase_articleId_fkey"
FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ArticlePurchase" ADD CONSTRAINT "ArticlePurchase_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ArticlePurchase" ADD CONSTRAINT "ArticlePurchase_paymentOrderId_fkey"
FOREIGN KEY ("paymentOrderId") REFERENCES "PaymentOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
