-- Extra AI tokens bought as a top-up pack, and token pack id on the order.
ALTER TABLE "Subscription" ADD COLUMN "aiTokensBonus" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PaymentOrder" ADD COLUMN "tokenPack" TEXT;
