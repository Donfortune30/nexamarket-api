CREATE TABLE "ProductStockAdjustment" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "previousStock" INTEGER NOT NULL,
  "newStock" INTEGER NOT NULL,
  "quantityDelta" INTEGER NOT NULL,
  "changedById" TEXT NOT NULL,
  "actorRole" VARCHAR(20) NOT NULL,
  "reason" VARCHAR(500),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductStockAdjustment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ProductStockAdjustment_productId_createdAt_idx" ON "ProductStockAdjustment"("productId", "createdAt");
CREATE INDEX "ProductStockAdjustment_vendorId_createdAt_idx" ON "ProductStockAdjustment"("vendorId", "createdAt");
ALTER TABLE "ProductStockAdjustment"
  ADD CONSTRAINT "ProductStockAdjustment_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductStockAdjustment" ENABLE ROW LEVEL SECURITY;
