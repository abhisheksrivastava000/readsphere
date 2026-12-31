-- Track AI tokens used during the current membership period.
ALTER TABLE "Subscription" ADD COLUMN "aiTokensUsed" INTEGER NOT NULL DEFAULT 0;
