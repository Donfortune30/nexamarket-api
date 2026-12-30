CREATE TABLE "ApiGatewayKey" (
  "id" TEXT NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "keyPrefix" VARCHAR(24) NOT NULL,
  "keyHash" VARCHAR(64) NOT NULL,
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "rateLimitPerMinute" INTEGER NOT NULL DEFAULT 60,
  "monthlyQuota" INTEGER,
  "usageCount" INTEGER NOT NULL DEFAULT 0,
  "lastUsedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdById" VARCHAR(100) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApiGatewayKey_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ApiGatewayKey_rateLimitPerMinute_check" CHECK ("rateLimitPerMinute" BETWEEN 1 AND 10000),
  CONSTRAINT "ApiGatewayKey_monthlyQuota_check" CHECK ("monthlyQuota" IS NULL OR "monthlyQuota" BETWEEN 1 AND 100000000)
);
CREATE UNIQUE INDEX "ApiGatewayKey_keyPrefix_key" ON "ApiGatewayKey"("keyPrefix");
CREATE UNIQUE INDEX "ApiGatewayKey_keyHash_key" ON "ApiGatewayKey"("keyHash");
CREATE INDEX "ApiGatewayKey_revokedAt_expiresAt_idx" ON "ApiGatewayKey"("revokedAt", "expiresAt");
CREATE INDEX "ApiGatewayKey_createdById_createdAt_idx" ON "ApiGatewayKey"("createdById", "createdAt");
ALTER TABLE "ApiGatewayKey" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "ApiGatewayWebhook" (
  "id" TEXT NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "targetUrl" VARCHAR(500) NOT NULL,
  "events" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdById" VARCHAR(100) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApiGatewayWebhook_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ApiGatewayWebhook_isActive_createdAt_idx" ON "ApiGatewayWebhook"("isActive", "createdAt");
ALTER TABLE "ApiGatewayWebhook" ENABLE ROW LEVEL SECURITY;
