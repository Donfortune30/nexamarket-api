ALTER TABLE "Product"
  ADD COLUMN "promotionNotifiedAt" TIMESTAMP(3);

CREATE INDEX "Product_promotionNotifiedAt_promotionStartsAt_idx"
  ON "Product"("promotionNotifiedAt", "promotionStartsAt");
