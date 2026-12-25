-- Add INR price columns and normalize existing single-currency prices to USD + INR.
ALTER TABLE "Book"
  ADD COLUMN "priceInrCents" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "audiobookPriceInrCents" INTEGER;

UPDATE "Book" SET
  "priceInrCents" = CASE WHEN "currency" = 'INR' THEN "priceCents" ELSE ROUND("priceCents" * 83)::INTEGER END,
  "audiobookPriceInrCents" = CASE
    WHEN "audiobookPriceCents" IS NULL THEN NULL
    WHEN "currency" = 'INR' THEN "audiobookPriceCents"
    ELSE ROUND("audiobookPriceCents" * 83)::INTEGER
  END,
  "priceCents" = CASE WHEN "currency" = 'INR' THEN ROUND("priceCents" / 83.0)::INTEGER ELSE "priceCents" END,
  "audiobookPriceCents" = CASE
    WHEN "audiobookPriceCents" IS NULL THEN NULL
    WHEN "currency" = 'INR' THEN ROUND("audiobookPriceCents" / 83.0)::INTEGER
    ELSE "audiobookPriceCents"
  END,
  "currency" = 'USD';

ALTER TABLE "StudioProject"
  ADD COLUMN "priceInrCents" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "audiobookPriceInrCents" INTEGER;

UPDATE "StudioProject" SET
  "priceInrCents" = CASE WHEN "currency" = 'INR' THEN "priceCents" ELSE ROUND("priceCents" * 83)::INTEGER END,
  "audiobookPriceInrCents" = CASE
    WHEN "audiobookPriceCents" IS NULL THEN NULL
    WHEN "currency" = 'INR' THEN "audiobookPriceCents"
    ELSE ROUND("audiobookPriceCents" * 83)::INTEGER
  END,
  "priceCents" = CASE WHEN "currency" = 'INR' THEN ROUND("priceCents" / 83.0)::INTEGER ELSE "priceCents" END,
  "audiobookPriceCents" = CASE
    WHEN "audiobookPriceCents" IS NULL THEN NULL
    WHEN "currency" = 'INR' THEN ROUND("audiobookPriceCents" / 83.0)::INTEGER
    ELSE "audiobookPriceCents"
  END,
  "currency" = 'USD';

ALTER TABLE "Article"
  ADD COLUMN "priceInrCents" INTEGER NOT NULL DEFAULT 0;

UPDATE "Article" SET
  "priceInrCents" = CASE WHEN "currency" = 'INR' THEN "priceCents" ELSE ROUND("priceCents" * 83)::INTEGER END,
  "priceCents" = CASE WHEN "currency" = 'INR' THEN ROUND("priceCents" / 83.0)::INTEGER ELSE "priceCents" END,
  "currency" = 'USD';
