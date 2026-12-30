-- Content reports for posts, comments, books and shared whiteboards.
ALTER TABLE "UserReport" ALTER COLUMN "reportedUserId" DROP NOT NULL,
ADD COLUMN "targetType" TEXT NOT NULL DEFAULT 'USER',
ADD COLUMN "targetId" TEXT,
ADD COLUMN "targetTitle" TEXT NOT NULL DEFAULT '';

CREATE INDEX "UserReport_targetType_targetId_idx" ON "UserReport"("targetType", "targetId");
