CREATE TABLE "SupplierExchangeRate" (
  "id" TEXT NOT NULL DEFAULT 'USD_NGN',
  "rate" DECIMAL(14,6) NOT NULL,
  "provider" VARCHAR(80) NOT NULL,
  "fetchedAt" TIMESTAMP(3) NOT NULL,
  "nextUpdateAt" TIMESTAMP(3) NOT NULL,
  "manualOverride" BOOLEAN NOT NULL DEFAULT false,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SupplierExchangeRate_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "ImportedProduct" ADD COLUMN "sourcePriceUsd" DECIMAL(14,2);
ALTER TABLE "ImportedProduct" ADD COLUMN "exchangeRate" DECIMAL(14,6);
