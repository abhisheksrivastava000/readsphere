-- AlterTable
ALTER TABLE "Article"
    ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'everyone',
    ADD COLUMN "commentPermission" TEXT NOT NULL DEFAULT 'everyone',
    ADD COLUMN "commentOrder" TEXT NOT NULL DEFAULT 'newest',
    ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "draftToken" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    ADD COLUMN "socialTitle" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "socialDescription" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "seoTitle" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "seoDescription" TEXT NOT NULL DEFAULT '';

-- CreateIndex
CREATE UNIQUE INDEX "Article_draftToken_key" ON "Article"("draftToken");
