-- CreateEnum
CREATE TYPE "AudioJobStatus" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "AudioJob" (
    "id" TEXT NOT NULL,
    "articleId" TEXT,
    "bookId" TEXT,
    "voice" TEXT NOT NULL DEFAULT 'default',
    "status" "AudioJobStatus" NOT NULL DEFAULT 'QUEUED',
    "storageKey" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AudioJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AudioJob_articleId_status_idx" ON "AudioJob"("articleId", "status");

-- CreateIndex
CREATE INDEX "AudioJob_bookId_status_idx" ON "AudioJob"("bookId", "status");

-- CreateIndex
CREATE INDEX "AudioJob_status_createdAt_idx" ON "AudioJob"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "AudioJob" ADD CONSTRAINT "AudioJob_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AudioJob" ADD CONSTRAINT "AudioJob_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;
