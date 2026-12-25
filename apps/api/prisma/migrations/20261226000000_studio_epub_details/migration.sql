-- AlterTable
ALTER TABLE "StudioProject"
    ADD COLUMN "tagline" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "isbn" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "publishedAt" TIMESTAMP(3),
    ADD COLUMN "priceCents" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "audiobookPriceCents" INTEGER,
    ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD';
