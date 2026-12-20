ALTER TABLE "OrderItem" ADD COLUMN "flashSaleItemId" TEXT;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_flashSaleItemId_fkey"
  FOREIGN KEY ("flashSaleItemId") REFERENCES "FlashSaleItem"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "OrderItem_flashSaleItemId_idx" ON "OrderItem"("flashSaleItemId");
