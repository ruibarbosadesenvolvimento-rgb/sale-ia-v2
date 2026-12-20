-- Social Auto Post Engine: additive tables only; no existing rows are modified.
CREATE TABLE "SocialBrand" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "facts" TEXT NOT NULL DEFAULT '[]',
  "verifiedClaims" TEXT NOT NULL DEFAULT '[]',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "SocialBrand_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "SocialWorkspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SocialBrand_workspaceId_slug_key" ON "SocialBrand"("workspaceId", "slug");
CREATE INDEX "SocialBrand_workspaceId_active_idx" ON "SocialBrand"("workspaceId", "active");

CREATE TABLE "SocialProduct" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "brandId" TEXT NOT NULL,
  "catalogProductId" TEXT,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "facts" TEXT NOT NULL DEFAULT '[]',
  "verifiedClaims" TEXT NOT NULL DEFAULT '[]',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "SocialProduct_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "SocialBrand" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SocialProduct_catalogProductId_fkey" FOREIGN KEY ("catalogProductId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SocialProduct_catalogProductId_key" ON "SocialProduct"("catalogProductId");
CREATE UNIQUE INDEX "SocialProduct_brandId_slug_key" ON "SocialProduct"("brandId", "slug");
CREATE INDEX "SocialProduct_brandId_active_idx" ON "SocialProduct"("brandId", "active");

CREATE TABLE "SocialPostJob" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "brandId" TEXT NOT NULL,
  "productId" TEXT,
  "socialAccountId" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "angle" TEXT,
  "contentHash" TEXT,
  "approvedContent" TEXT,
  "approvedAt" DATETIME,
  "approvedBy" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "nextAttemptAt" DATETIME,
  "lockedAt" DATETIME,
  "externalPostId" TEXT,
  "publishedUrl" TEXT,
  "lastError" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "SocialPostJob_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "SocialBrand" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SocialPostJob_productId_fkey" FOREIGN KEY ("productId") REFERENCES "SocialProduct" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SocialPostJob_socialAccountId_fkey" FOREIGN KEY ("socialAccountId") REFERENCES "SocialAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SocialPostJob_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SocialPostJob_postId_key" ON "SocialPostJob"("postId");
CREATE UNIQUE INDEX "SocialPostJob_idempotencyKey_key" ON "SocialPostJob"("idempotencyKey");
CREATE INDEX "SocialPostJob_status_nextAttemptAt_idx" ON "SocialPostJob"("status", "nextAttemptAt");
CREATE INDEX "SocialPostJob_socialAccountId_status_createdAt_idx" ON "SocialPostJob"("socialAccountId", "status", "createdAt");
CREATE INDEX "SocialPostJob_brandId_createdAt_idx" ON "SocialPostJob"("brandId", "createdAt");

CREATE TABLE "SocialPostMetric" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "jobId" TEXT NOT NULL,
  "metric" TEXT NOT NULL,
  "value" REAL NOT NULL,
  "source" TEXT NOT NULL,
  "observedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SocialPostMetric_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "SocialPostJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "SocialPostMetric_jobId_observedAt_idx" ON "SocialPostMetric"("jobId", "observedAt");
CREATE INDEX "SocialPostMetric_metric_observedAt_idx" ON "SocialPostMetric"("metric", "observedAt");
