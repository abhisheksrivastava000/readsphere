-- Track when membership and rental expiry reminder emails were sent.
ALTER TABLE "Rental" ADD COLUMN "expiryReminderSentAt" TIMESTAMP(3);
ALTER TABLE "Subscription" ADD COLUMN "expiryReminderSentAt" TIMESTAMP(3);
