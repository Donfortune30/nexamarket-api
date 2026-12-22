ALTER TABLE "Product"
  ADD COLUMN "publishAt" TIMESTAMP(3),
  ADD COLUMN "promotionPrice" DECIMAL(14,2),
  ADD COLUMN "promotionStartsAt" TIMESTAMP(3),
  ADD COLUMN "promotionEndsAt" TIMESTAMP(3);

CREATE INDEX "Product_publishAt_status_idx" ON "Product"("publishAt", "status");
CREATE INDEX "Product_promotionStartsAt_promotionEndsAt_idx" ON "Product"("promotionStartsAt", "promotionEndsAt");
