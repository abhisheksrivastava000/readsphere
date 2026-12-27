-- AlterEnum
ALTER TYPE "StudioProjectStatus" ADD VALUE 'IN_REVIEW';

-- AlterTable
ALTER TABLE "StudioProject" ADD COLUMN     "reviewNote" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "submittedAt" TIMESTAMP(3);
