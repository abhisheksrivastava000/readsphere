-- Synced shelf, read-list and bookmark rows for each account.
CREATE TABLE "BookListEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookListEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BookListEntry_userId_kind_bookId_key" ON "BookListEntry"("userId", "kind", "bookId");
CREATE INDEX "BookListEntry_userId_kind_idx" ON "BookListEntry"("userId", "kind");

ALTER TABLE "BookListEntry" ADD CONSTRAINT "BookListEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
