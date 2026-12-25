CREATE TABLE "ProjectProgressSnapshot" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "technicalPercent" INTEGER NOT NULL,
  "operationalPercent" INTEGER NOT NULL,
  "overallPercent" INTEGER NOT NULL,
  "remainingPercent" INTEGER NOT NULL,
  "trend" INTEGER NOT NULL DEFAULT 0,
  "fingerprint" TEXT NOT NULL,
  "modulesJson" TEXT NOT NULL,
  "blockersJson" TEXT NOT NULL,
  "checksJson" TEXT NOT NULL
);
CREATE UNIQUE INDEX "ProjectProgressSnapshot_fingerprint_key" ON "ProjectProgressSnapshot"("fingerprint");
CREATE INDEX "ProjectProgressSnapshot_createdAt_idx" ON "ProjectProgressSnapshot"("createdAt");
