CREATE TABLE "ProductModerationHistory" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "fromStatus" "ProductStatus" NOT NULL,
  "toStatus" "ProductStatus" NOT NULL,
  "note" TEXT,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductModerationHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ProductModerationHistory_productId_createdAt_idx" ON "ProductModerationHistory"("productId", "createdAt");
CREATE INDEX "ProductModerationHistory_changedById_createdAt_idx" ON "ProductModerationHistory"("changedById", "createdAt");
ALTER TABLE "ProductModerationHistory" ADD CONSTRAINT "ProductModerationHistory_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;