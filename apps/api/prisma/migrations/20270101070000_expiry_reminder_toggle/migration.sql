-- Let readers turn membership and rental expiry reminder emails off.
ALTER TABLE "UserProfile" ADD COLUMN "expiryReminderEnabled" BOOLEAN NOT NULL DEFAULT true;
