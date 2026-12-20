CREATE TYPE "VendorLedgerEntryType" AS ENUM (
  'SELLER_CREDIT',
  'MARKETPLACE_COMMISSION',
  'ADJUSTMENT_CREDIT',
  'ADJUSTMENT_DEBIT',
  'REFUND_REVERSAL'
);

CREATE TABLE "VendorLedgerEntry" (
  "id" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "vendorOrderId" TEXT,
  "paymentId" TEXT,
  "entryType" "VendorLedgerEntryType" NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "sourceKey" TEXT NOT NULL,
  "description" VARCHAR(500),
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VendorLedgerEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VendorLedgerEntry_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "VendorLedgerEntry_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "VendorLedgerEntry_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "VendorLedgerEntry_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "VendorLedgerEntry_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "VendorLedgerEntry_sourceKey_key" ON "VendorLedgerEntry"("sourceKey");
CREATE INDEX "VendorLedgerEntry_vendorId_createdAt_idx" ON "VendorLedgerEntry"("vendorId", "createdAt");
CREATE INDEX "VendorLedgerEntry_orderId_idx" ON "VendorLedgerEntry"("orderId");
CREATE INDEX "VendorLedgerEntry_paymentId_idx" ON "VendorLedgerEntry"("paymentId");

ALTER TABLE public."VendorLedgerEntry" ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.prevent_vendor_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Vendor ledger entries are immutable; append a correcting entry instead.';
END;
$$;

CREATE TRIGGER "VendorLedgerEntry_immutable"
BEFORE UPDATE OR DELETE ON public."VendorLedgerEntry"
FOR EACH ROW EXECUTE FUNCTION public.prevent_vendor_ledger_mutation();
