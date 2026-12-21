CREATE TABLE "InventoryStockMovement" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "movementType" VARCHAR(40) NOT NULL,
  "quantityDelta" INTEGER NOT NULL,
  "stockBefore" INTEGER NOT NULL,
  "stockAfter" INTEGER NOT NULL,
  "actorId" TEXT,
  "actorRole" VARCHAR(20) NOT NULL,
  "reason" VARCHAR(500),
  "sourceKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryStockMovement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InventoryStockMovement_sourceKey_key" ON "InventoryStockMovement"("sourceKey");
CREATE INDEX "InventoryStockMovement_productId_createdAt_idx" ON "InventoryStockMovement"("productId", "createdAt");
CREATE INDEX "InventoryStockMovement_vendorId_createdAt_idx" ON "InventoryStockMovement"("vendorId", "createdAt");
CREATE INDEX "InventoryStockMovement_orderId_createdAt_idx" ON "InventoryStockMovement"("orderId", "createdAt");
ALTER TABLE "InventoryStockMovement"
  ADD CONSTRAINT "InventoryStockMovement_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryStockMovement" ENABLE ROW LEVEL SECURITY;
