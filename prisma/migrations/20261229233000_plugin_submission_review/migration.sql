CREATE TYPE "MarketplacePluginSubmissionStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'NEEDS_CHANGES', 'APPROVED', 'REJECTED');

CREATE TABLE "MarketplacePluginSubmission" (
  "id" TEXT NOT NULL,
  "pluginSlug" VARCHAR(64) NOT NULL,
  "pluginName" VARCHAR(80) NOT NULL,
  "manifestVersion" VARCHAR(40) NOT NULL,
  "manifest" JSONB NOT NULL,
  "developerName" VARCHAR(120) NOT NULL,
  "developerEmail" VARCHAR(254) NOT NULL,
  "organization" VARCHAR(160),
  "repositoryUrl" VARCHAR(500),
  "adapterNotes" VARCHAR(4000) NOT NULL,
  "status" "MarketplacePluginSubmissionStatus" NOT NULL DEFAULT 'SUBMITTED',
  "submittedById" VARCHAR(100) NOT NULL,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedById" VARCHAR(100),
  "reviewedAt" TIMESTAMP(3),
  "reviewNote" VARCHAR(2000),
  "adapterReference" VARCHAR(120),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MarketplacePluginSubmission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MarketplacePluginSubmission_pluginSlug_manifestVersion_key" ON "MarketplacePluginSubmission"("pluginSlug", "manifestVersion");
CREATE INDEX "MarketplacePluginSubmission_status_submittedAt_idx" ON "MarketplacePluginSubmission"("status", "submittedAt");
CREATE INDEX "MarketplacePluginSubmission_developerEmail_submittedAt_idx" ON "MarketplacePluginSubmission"("developerEmail", "submittedAt");
