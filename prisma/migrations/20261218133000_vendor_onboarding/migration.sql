ALTER TABLE "Vendor"
  ADD COLUMN "businessType" TEXT NOT NULL DEFAULT 'Other',
  ADD COLUMN "businessAddress" TEXT NOT NULL DEFAULT 'Not provided',
  ADD COLUMN "contactPhone" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "contactEmail" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "termsAcceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "reviewNote" TEXT,
  ADD COLUMN "reviewedAt" TIMESTAMP(3),
  ADD COLUMN "reviewedById" TEXT;

CREATE INDEX "Vendor_status_createdAt_idx" ON "Vendor"("status", "createdAt");

ALTER TABLE "Vendor"
  ALTER COLUMN "businessType" DROP DEFAULT,
  ALTER COLUMN "businessAddress" DROP DEFAULT,
  ALTER COLUMN "contactPhone" DROP DEFAULT,
  ALTER COLUMN "contactEmail" DROP DEFAULT,
  ALTER COLUMN "termsAcceptedAt" DROP DEFAULT;
