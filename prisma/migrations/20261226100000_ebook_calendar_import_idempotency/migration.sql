CREATE TABLE "FactoryEbookCalendarImport" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL,
  "importKey" TEXT NOT NULL,
  "bookTitle" TEXT NOT NULL,
  "bookTheme" TEXT NOT NULL,
  "postCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FactoryEbookCalendarImport_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "SocialWorkspace" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "FactoryEbookCalendarImport_importKey_key"
ON "FactoryEbookCalendarImport"("importKey");

CREATE INDEX "FactoryEbookCalendarImport_workspaceId_createdAt_idx"
ON "FactoryEbookCalendarImport"("workspaceId", "createdAt");
