-- Readers who can edit another reader's whiteboard.
CREATE TABLE "WhiteboardCollaborator" (
    "id" TEXT NOT NULL,
    "whiteboardId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhiteboardCollaborator_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WhiteboardCollaborator_whiteboardId_userId_key" ON "WhiteboardCollaborator"("whiteboardId", "userId");
CREATE INDEX "WhiteboardCollaborator_userId_idx" ON "WhiteboardCollaborator"("userId");

ALTER TABLE "WhiteboardCollaborator" ADD CONSTRAINT "WhiteboardCollaborator_whiteboardId_fkey" FOREIGN KEY ("whiteboardId") REFERENCES "Whiteboard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhiteboardCollaborator" ADD CONSTRAINT "WhiteboardCollaborator_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
