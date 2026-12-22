ALTER TABLE "VendorOrder"
  ADD COLUMN "carrierName" VARCHAR(80),
  ADD COLUMN "trackingNumber" VARCHAR(100),
  ADD COLUMN "trackingUrl" VARCHAR(500),
  ADD COLUMN "estimatedDeliveryAt" TIMESTAMP(3),
  ADD COLUMN "shippedAt" TIMESTAMP(3),
  ADD COLUMN "deliveredAt" TIMESTAMP(3);
