ALTER TYPE "VendorLedgerEntryType" ADD VALUE 'SELLER_PAYOUT';

CREATE TYPE "VendorPayoutStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'PAID');

CREATE TABLE "VendorPayoutAccount" (
  "id" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "bankCode" VARCHAR(20) NOT NULL,
  "bankName" VARCHAR(120) NOT NULL,
  "accountName" VARCHAR(160) NOT NULL,
  "accountNumberLast4" VARCHAR(4) NOT NULL,
  "recipientCode" VARCHAR(80) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'NGN',
  "verifiedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VendorPayoutAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorPayoutRequest" (
  "id" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'NGN',
  "status" "VendorPayoutStatus" NOT NULL DEFAULT 'REQUESTED',
  "bankName" VARCHAR(120) NOT NULL,
  "accountName" VARCHAR(160) NOT NULL,
  "accountNumberLast4" VARCHAR(4) NOT NULL,
  "recipientCode" VARCHAR(80) NOT NULL,
  "requestedById" TEXT NOT NULL,
  "reviewedById" TEXT,
  "reviewNote" VARCHAR(1000),
  "externalReference" VARCHAR(120),
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VendorPayoutRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorPayoutHistory" (
  "id" TEXT NOT NULL,
  "payoutRequestId" TEXT NOT NULL,
  "fromStatus" "VendorPayoutStatus",
  "toStatus" "VendorPayoutStatus" NOT NULL,
  "note" VARCHAR(1000),
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VendorPayoutHistory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VendorPayoutAccount_vendorId_key" ON "VendorPayoutAccount"("vendorId");
CREATE UNIQUE INDEX "VendorPayoutAccount_recipientCode_key" ON "VendorPayoutAccount"("recipientCode");
CREATE UNIQUE INDEX "VendorPayoutRequest_externalReference_key" ON "VendorPayoutRequest"("externalReference");
CREATE INDEX "VendorPayoutRequest_vendorId_status_createdAt_idx" ON "VendorPayoutRequest"("vendorId", "status", "createdAt");
CREATE INDEX "VendorPayoutRequest_status_createdAt_idx" ON "VendorPayoutRequest"("status", "createdAt");
CREATE INDEX "VendorPayoutHistory_payoutRequestId_createdAt_idx" ON "VendorPayoutHistory"("payoutRequestId", "createdAt");
CREATE INDEX "VendorPayoutHistory_changedById_createdAt_idx" ON "VendorPayoutHistory"("changedById", "createdAt");

ALTER TABLE "VendorPayoutAccount"
  ADD CONSTRAINT "VendorPayoutAccount_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VendorPayoutRequest"
  ADD CONSTRAINT "VendorPayoutRequest_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorPayoutHistory"
  ADD CONSTRAINT "VendorPayoutHistory_payoutRequestId_fkey"
  FOREIGN KEY ("payoutRequestId") REFERENCES "VendorPayoutRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "VendorPayoutAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VendorPayoutRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VendorPayoutHistory" ENABLE ROW LEVEL SECURITY;

DO $body$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "VendorPayoutAccount" FROM anon';
    EXECUTE 'REVOKE ALL ON TABLE "VendorPayoutRequest" FROM anon';
    EXECUTE 'REVOKE ALL ON TABLE "VendorPayoutHistory" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "VendorPayoutAccount" FROM authenticated';
    EXECUTE 'REVOKE ALL ON TABLE "VendorPayoutRequest" FROM authenticated';
    EXECUTE 'REVOKE ALL ON TABLE "VendorPayoutHistory" FROM authenticated';
  END IF;
END
$body$;
