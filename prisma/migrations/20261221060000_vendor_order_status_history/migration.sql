CREATE TABLE "VendorOrderStatusHistory" (
  "id" TEXT NOT NULL,
  "vendorOrderId" TEXT NOT NULL,
  "fromStatus" "VendorOrderStatus",
  "toStatus" "VendorOrderStatus" NOT NULL,
  "actorRole" VARCHAR(20) NOT NULL,
  "changedById" TEXT NOT NULL,
  "note" VARCHAR(500),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VendorOrderStatusHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VendorOrderStatusHistory_vendorOrderId_createdAt_idx"
  ON "VendorOrderStatusHistory"("vendorOrderId", "createdAt");
CREATE INDEX "VendorOrderStatusHistory_changedById_createdAt_idx"
  ON "VendorOrderStatusHistory"("changedById", "createdAt");
ALTER TABLE "VendorOrderStatusHistory"
  ADD CONSTRAINT "VendorOrderStatusHistory_vendorOrderId_fkey"
  FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VendorOrderStatusHistory" ENABLE ROW LEVEL SECURITY;
