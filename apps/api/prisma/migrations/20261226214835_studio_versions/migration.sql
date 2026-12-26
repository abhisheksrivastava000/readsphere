-- CreateTable
CREATE TABLE "StudioProjectVersion" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'Untitled book',
    "subtitle" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "authors" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "genre" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "tagline" TEXT NOT NULL DEFAULT '',
    "isbn" TEXT NOT NULL DEFAULT '',
    "publishedAt" TIMESTAMP(3),
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "priceInrCents" INTEGER NOT NULL DEFAULT 0,
    "audiobookPriceCents" INTEGER,
    "audiobookPriceInrCents" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "reason" TEXT NOT NULL DEFAULT 'AUTOSAVE',
    "wordCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudioProjectVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudioProjectVersion_projectId_createdAt_idx" ON "StudioProjectVersion"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "StudioProjectVersion_userId_createdAt_idx" ON "StudioProjectVersion"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "StudioProjectVersion" ADD CONSTRAINT "StudioProjectVersion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "StudioProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioProjectVersion" ADD CONSTRAINT "StudioProjectVersion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
