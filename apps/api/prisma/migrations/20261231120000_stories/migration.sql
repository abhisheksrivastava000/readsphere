-- 24-hour stories with text, image, audio or video content.
CREATE TYPE "StoryKind" AS ENUM ('TEXT', 'IMAGE', 'AUDIO', 'VIDEO');

CREATE TABLE "Story" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "StoryKind" NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "storageKey" TEXT,
    "mimeType" TEXT,
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Story_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Story_storageKey_key" ON "Story"("storageKey");
CREATE INDEX "Story_expiresAt_idx" ON "Story"("expiresAt");
CREATE INDEX "Story_userId_createdAt_idx" ON "Story"("userId", "createdAt");

ALTER TABLE "Story" ADD CONSTRAINT "Story_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
