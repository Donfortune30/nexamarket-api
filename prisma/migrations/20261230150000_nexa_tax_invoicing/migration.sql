ALTER TABLE "Order" ADD COLUMN "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "taxBreakdown" JSONB NOT NULL DEFAULT '[]'::jsonb;
CREATE TABLE "TaxRule" (
  "id" TEXT NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "country" VARCHAR(80) NOT NULL,
  "state" VARCHAR(100),
  "ratePercent" DECIMAL(7,4) NOT NULL,
  "appliesToShipping" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TaxRule_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TaxRule_country_state_isActive_priority_idx" ON "TaxRule"("country","state","isActive","priority");
ALTER TABLE "TaxRule" ENABLE ROW LEVEL SECURITY;
