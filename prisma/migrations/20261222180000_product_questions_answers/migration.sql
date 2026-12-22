CREATE TYPE "ProductQuestionStatus" AS ENUM ('OPEN', 'ANSWERED', 'HIDDEN');

CREATE TABLE "ProductQuestion" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "question" VARCHAR(2000) NOT NULL,
  "answer" VARCHAR(2000),
  "status" "ProductQuestionStatus" NOT NULL DEFAULT 'OPEN',
  "answeredById" TEXT,
  "answeredAt" TIMESTAMP(3),
  "moderatedAt" TIMESTAMP(3),
  "moderatedById" TEXT,
  "moderationNote" VARCHAR(1000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductQuestion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProductQuestion_productId_status_createdAt_idx" ON "ProductQuestion"("productId", "status", "createdAt");
CREATE INDEX "ProductQuestion_vendorId_status_updatedAt_idx" ON "ProductQuestion"("vendorId", "status", "updatedAt");
CREATE INDEX "ProductQuestion_customerId_createdAt_idx" ON "ProductQuestion"("customerId", "createdAt");

ALTER TABLE "ProductQuestion" ADD CONSTRAINT "ProductQuestion_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductQuestion" ADD CONSTRAINT "ProductQuestion_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductQuestion" ADD CONSTRAINT "ProductQuestion_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductQuestion" ADD CONSTRAINT "ProductQuestion_answeredById_fkey"
  FOREIGN KEY ("answeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Public clients cannot bypass the NestJS API's publication and ownership rules.
ALTER TABLE public."ProductQuestion" ENABLE ROW LEVEL SECURITY;
