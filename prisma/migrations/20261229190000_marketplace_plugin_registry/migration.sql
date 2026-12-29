CREATE TYPE "MarketplacePluginKind" AS ENUM ('NATIVE', 'EXTERNAL');
CREATE TYPE "MarketplacePluginStatus" AS ENUM ('AVAILABLE', 'INSTALLED', 'ENABLED', 'DISABLED', 'ERROR');
CREATE TABLE "MarketplacePlugin" (
 "id" TEXT NOT NULL,"slug" TEXT NOT NULL,"name" TEXT NOT NULL,"description" TEXT NOT NULL,
 "version" TEXT NOT NULL DEFAULT '1.0.0',"kind" "MarketplacePluginKind" NOT NULL,"category" TEXT NOT NULL,
 "provider" TEXT,"status" "MarketplacePluginStatus" NOT NULL DEFAULT 'AVAILABLE',"manifest" JSONB NOT NULL,
 "configCiphertext" TEXT,"configKeyVersion" INTEGER NOT NULL DEFAULT 1,"installedAt" TIMESTAMP(3),
 "enabledAt" TIMESTAMP(3),"lastHealthStatus" TEXT,"lastHealthAt" TIMESTAMP(3),"lastError" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "MarketplacePlugin_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarketplacePlugin_slug_key" ON "MarketplacePlugin"("slug");
CREATE INDEX "MarketplacePlugin_kind_category_idx" ON "MarketplacePlugin"("kind","category");
CREATE INDEX "MarketplacePlugin_status_updatedAt_idx" ON "MarketplacePlugin"("status","updatedAt");
