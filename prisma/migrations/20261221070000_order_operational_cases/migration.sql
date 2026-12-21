CREATE TYPE "OrderOperationalCaseType" AS ENUM ('DELIVERY_EXCEPTION', 'CUSTOMER_DISPUTE', 'SELLER_ISSUE', 'CANCELLATION_REVIEW', 'OTHER');
CREATE TYPE "OrderOperationalCaseStatus" AS ENUM ('OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED');
CREATE TYPE "OrderOperationalCasePriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

CREATE TABLE "OrderOperationalCase" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "caseType" "OrderOperationalCaseType" NOT NULL,
  "status" "OrderOperationalCaseStatus" NOT NULL DEFAULT 'OPEN',
  "priority" "OrderOperationalCasePriority" NOT NULL DEFAULT 'NORMAL',
  "summary" VARCHAR(1000) NOT NULL,
  "resolution" VARCHAR(2000),
  "createdById" TEXT NOT NULL,
  "updatedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrderOperationalCase_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OrderOperationalCase_orderId_status_createdAt_idx" ON "OrderOperationalCase"("orderId", "status", "createdAt");
CREATE INDEX "OrderOperationalCase_status_priority_createdAt_idx" ON "OrderOperationalCase"("status", "priority", "createdAt");
ALTER TABLE "OrderOperationalCase" ADD CONSTRAINT "OrderOperationalCase_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "OrderOperationalCaseHistory" (
  "id" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "fromStatus" "OrderOperationalCaseStatus",
  "toStatus" "OrderOperationalCaseStatus" NOT NULL,
  "fromPriority" "OrderOperationalCasePriority",
  "toPriority" "OrderOperationalCasePriority" NOT NULL,
  "note" VARCHAR(2000),
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderOperationalCaseHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OrderOperationalCaseHistory_caseId_createdAt_idx" ON "OrderOperationalCaseHistory"("caseId", "createdAt");
CREATE INDEX "OrderOperationalCaseHistory_changedById_createdAt_idx" ON "OrderOperationalCaseHistory"("changedById", "createdAt");
ALTER TABLE "OrderOperationalCaseHistory" ADD CONSTRAINT "OrderOperationalCaseHistory_caseId_fkey"
  FOREIGN KEY ("caseId") REFERENCES "OrderOperationalCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrderOperationalCase" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrderOperationalCaseHistory" ENABLE ROW LEVEL SECURITY;
