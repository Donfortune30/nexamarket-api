ALTER TYPE "VendorLedgerEntryType" ADD VALUE IF NOT EXISTS 'PAYOUT_REVERSAL';

ALTER TABLE "VendorPayoutRequest"
  ADD COLUMN "transferReference" VARCHAR(50),
  ADD COLUMN "transferCode" VARCHAR(80),
  ADD COLUMN "transferStatus" VARCHAR(30),
  ADD COLUMN "transferFailureReason" VARCHAR(500),
  ADD COLUMN "transferInitiatedAt" TIMESTAMP(3),
  ADD COLUMN "transferUpdatedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "VendorPayoutRequest_transferReference_key"
  ON "VendorPayoutRequest"("transferReference");
