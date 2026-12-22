CREATE TYPE "ProductDisplaySection" AS ENUM ('STANDARD', 'NEW_ARRIVAL', 'SPECIAL_OFFER');
ALTER TABLE "Product" ADD COLUMN "displaySection" "ProductDisplaySection" NOT NULL DEFAULT 'STANDARD';
CREATE INDEX "Product_displaySection_status_publishAt_idx" ON "Product"("displaySection", "status", "publishAt");
