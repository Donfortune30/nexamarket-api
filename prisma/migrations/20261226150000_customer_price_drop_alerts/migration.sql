CREATE TABLE "PriceDropSubscription" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "targetPrice" DECIMAL(14,2),
  "lastNotifiedPrice" DECIMAL(14,2),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PriceDropSubscription_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PriceDropSubscription_targetPrice_positive_check" CHECK ("targetPrice" IS NULL OR "targetPrice" > 0),
  CONSTRAINT "PriceDropSubscription_lastNotifiedPrice_positive_check" CHECK ("lastNotifiedPrice" IS NULL OR "lastNotifiedPrice" > 0),
  CONSTRAINT "PriceDropSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PriceDropSubscription_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PriceDropSubscription_userId_productId_key" ON "PriceDropSubscription"("userId", "productId");
CREATE INDEX "PriceDropSubscription_productId_isActive_idx" ON "PriceDropSubscription"("productId", "isActive");
CREATE INDEX "PriceDropSubscription_userId_isActive_updatedAt_idx" ON "PriceDropSubscription"("userId", "isActive", "updatedAt");

ALTER TABLE "PriceDropSubscription" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "PriceDropSubscription" FROM PUBLIC;
