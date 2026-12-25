CREATE TYPE "ReturnRequestType" AS ENUM ('RETURN', 'EXCHANGE');
CREATE TYPE "ReturnRequestStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'IN_TRANSIT', 'RECEIVED', 'EXCHANGE_COMPLETED', 'CLOSED');

CREATE TABLE "ReturnRequest" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "vendorOrderId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "requestType" "ReturnRequestType" NOT NULL,
  "status" "ReturnRequestStatus" NOT NULL DEFAULT 'REQUESTED',
  "reason" VARCHAR(1000) NOT NULL,
  "items" JSONB NOT NULL,
  "sellerResponse" VARCHAR(1000),
  "resolutionNote" VARCHAR(1000),
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReturnRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReturnRequest_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ReturnRequest_vendorOrderId_fkey" FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ReturnRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "ReturnRequestHistory" (
  "id" TEXT NOT NULL,
  "returnRequestId" TEXT NOT NULL,
  "fromStatus" "ReturnRequestStatus",
  "toStatus" "ReturnRequestStatus" NOT NULL,
  "note" VARCHAR(2000),
  "changedById" TEXT NOT NULL,
  "actorRole" VARCHAR(20) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReturnRequestHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReturnRequestHistory_returnRequestId_fkey" FOREIGN KEY ("returnRequestId") REFERENCES "ReturnRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ReturnRequest_customerId_requestedAt_idx" ON "ReturnRequest"("customerId", "requestedAt");
CREATE INDEX "ReturnRequest_vendorOrderId_status_requestedAt_idx" ON "ReturnRequest"("vendorOrderId", "status", "requestedAt");
CREATE INDEX "ReturnRequest_status_requestedAt_idx" ON "ReturnRequest"("status", "requestedAt");
CREATE INDEX "ReturnRequestHistory_returnRequestId_createdAt_idx" ON "ReturnRequestHistory"("returnRequestId", "createdAt");
CREATE INDEX "ReturnRequestHistory_changedById_createdAt_idx" ON "ReturnRequestHistory"("changedById", "createdAt");

ALTER TABLE public."ReturnRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ReturnRequestHistory" ENABLE ROW LEVEL SECURITY;
