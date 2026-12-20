CREATE TABLE "FeaturedPlacement" (
  "id" TEXT NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "productId" TEXT NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FeaturedPlacement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FeaturedPlacement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "FeaturedPlacement_isActive_startsAt_endsAt_position_idx" ON "FeaturedPlacement"("isActive","startsAt","endsAt","position");
CREATE INDEX "FeaturedPlacement_productId_idx" ON "FeaturedPlacement"("productId");

CREATE TABLE "FeaturedPlacementHistory" (
  "id" TEXT NOT NULL,
  "placementId" TEXT NOT NULL,
  "action" VARCHAR(30) NOT NULL,
  "details" JSONB,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeaturedPlacementHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FeaturedPlacementHistory_placementId_fkey" FOREIGN KEY ("placementId") REFERENCES "FeaturedPlacement"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "FeaturedPlacementHistory_placementId_createdAt_idx" ON "FeaturedPlacementHistory"("placementId","createdAt");

CREATE TABLE "FlashSale" (
  "id" TEXT NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "description" VARCHAR(500),
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT NOT NULL,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FlashSale_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FlashSale_valid_window" CHECK ("endsAt" > "startsAt")
);
CREATE INDEX "FlashSale_isActive_startsAt_endsAt_idx" ON "FlashSale"("isActive","startsAt","endsAt");

CREATE TABLE "FlashSaleItem" (
  "id" TEXT NOT NULL,
  "flashSaleId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "salePrice" DECIMAL(14,2) NOT NULL,
  "quantityLimit" INTEGER NOT NULL,
  "soldQuantity" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FlashSaleItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FlashSaleItem_salePrice_positive" CHECK ("salePrice" > 0),
  CONSTRAINT "FlashSaleItem_quantity_positive" CHECK ("quantityLimit" > 0),
  CONSTRAINT "FlashSaleItem_sold_within_limit" CHECK ("soldQuantity" >= 0 AND "soldQuantity" <= "quantityLimit"),
  CONSTRAINT "FlashSaleItem_flashSaleId_fkey" FOREIGN KEY ("flashSaleId") REFERENCES "FlashSale"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FlashSaleItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "FlashSaleItem_flashSaleId_productId_key" ON "FlashSaleItem"("flashSaleId","productId");
CREATE INDEX "FlashSaleItem_productId_idx" ON "FlashSaleItem"("productId");

CREATE TABLE "FlashSaleHistory" (
  "id" TEXT NOT NULL,
  "flashSaleId" TEXT NOT NULL,
  "action" VARCHAR(30) NOT NULL,
  "details" JSONB,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FlashSaleHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FlashSaleHistory_flashSaleId_fkey" FOREIGN KEY ("flashSaleId") REFERENCES "FlashSale"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "FlashSaleHistory_flashSaleId_createdAt_idx" ON "FlashSaleHistory"("flashSaleId","createdAt");

ALTER TABLE public."FeaturedPlacement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FeaturedPlacementHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FlashSale" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FlashSaleItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FlashSaleHistory" ENABLE ROW LEVEL SECURITY;
