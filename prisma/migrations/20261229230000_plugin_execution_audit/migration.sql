CREATE TABLE "MarketplacePluginExecution" (
  "id" TEXT NOT NULL,
  "pluginSlug" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorId" TEXT,
  "status" TEXT NOT NULL,
  "durationMs" INTEGER NOT NULL,
  "errorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketplacePluginExecution_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MarketplacePluginExecution_pluginSlug_createdAt_idx" ON "MarketplacePluginExecution"("pluginSlug", "createdAt");
CREATE INDEX "MarketplacePluginExecution_status_createdAt_idx" ON "MarketplacePluginExecution"("status", "createdAt");
