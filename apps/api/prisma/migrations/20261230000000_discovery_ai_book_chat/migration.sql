-- CreateEnum
CREATE TYPE "BookChatRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateTable
CREATE TABLE "BookChatMessage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "role" "BookChatRole" NOT NULL,
    "body" TEXT NOT NULL,
    "citations" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BookChatMessage_userId_bookId_createdAt_idx" ON "BookChatMessage"("userId", "bookId", "createdAt");

-- AddForeignKey
ALTER TABLE "BookChatMessage" ADD CONSTRAINT "BookChatMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
