-- Create an append-only audit trail for vendor lifecycle changes.
CREATE TABLE "VendorStatusHistory" (
  "id" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "fromStatus" "VendorStatus",
  "toStatus" "VendorStatus" NOT NULL,
  "note" TEXT,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VendorStatusHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VendorStatusHistory_vendorId_createdAt_idx" ON "VendorStatusHistory"("vendorId", "createdAt");
CREATE INDEX "VendorStatusHistory_changedById_createdAt_idx" ON "VendorStatusHistory"("changedById", "createdAt");
ALTER TABLE "VendorStatusHistory" ADD CONSTRAINT "VendorStatusHistory_vendorId_fkey"
FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
