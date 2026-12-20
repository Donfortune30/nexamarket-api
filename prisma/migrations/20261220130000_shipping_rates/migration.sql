CREATE TABLE "ShippingRate" (
  "id" TEXT NOT NULL,
  "country" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "city" TEXT,
  "methodName" TEXT NOT NULL,
  "fee" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "minDeliveryDays" INTEGER NOT NULL DEFAULT 1,
  "maxDeliveryDays" INTEGER NOT NULL DEFAULT 5,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ShippingRate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ShippingRate_country_state_isActive_idx" ON "ShippingRate"("country", "state", "isActive");
CREATE INDEX "ShippingRate_country_state_city_isActive_idx" ON "ShippingRate"("country", "state", "city", "isActive");
