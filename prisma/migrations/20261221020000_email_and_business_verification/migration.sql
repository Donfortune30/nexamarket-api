CREATE TYPE "BusinessVerificationStatus" AS ENUM ('PENDING', 'NEEDS_CORRECTION', 'VERIFIED', 'REJECTED');

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMP(3);

CREATE TABLE "EmailVerificationToken" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailVerificationToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EmailVerificationToken_tokenHash_key" ON "EmailVerificationToken"("tokenHash");
CREATE INDEX "EmailVerificationToken_userId_expiresAt_idx" ON "EmailVerificationToken"("userId", "expiresAt");
ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VendorBusinessVerification" (
  "id" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "legalBusinessName" VARCHAR(160) NOT NULL,
  "cacRegistrationNumber" VARCHAR(40) NOT NULL,
  "businessAddress" VARCHAR(300) NOT NULL,
  "documentPath" VARCHAR(500) NOT NULL,
  "status" "BusinessVerificationStatus" NOT NULL DEFAULT 'PENDING',
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  "reviewedById" TEXT,
  "reviewNote" VARCHAR(1000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VendorBusinessVerification_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VendorBusinessVerification_vendorId_key" ON "VendorBusinessVerification"("vendorId");
CREATE INDEX "VendorBusinessVerification_status_submittedAt_idx" ON "VendorBusinessVerification"("status", "submittedAt");
CREATE INDEX "VendorBusinessVerification_cacRegistrationNumber_idx" ON "VendorBusinessVerification"("cacRegistrationNumber");
ALTER TABLE "VendorBusinessVerification" ADD CONSTRAINT "VendorBusinessVerification_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VendorBusinessVerificationHistory" (
  "id" TEXT NOT NULL,
  "verificationId" TEXT NOT NULL,
  "fromStatus" "BusinessVerificationStatus",
  "toStatus" "BusinessVerificationStatus" NOT NULL,
  "note" VARCHAR(1000),
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VendorBusinessVerificationHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VendorBusinessVerificationHistory_verificationId_createdAt_idx"
  ON "VendorBusinessVerificationHistory"("verificationId", "createdAt");
CREATE INDEX "VendorBusinessVerificationHistory_changedById_createdAt_idx"
  ON "VendorBusinessVerificationHistory"("changedById", "createdAt");
ALTER TABLE "VendorBusinessVerificationHistory" ADD CONSTRAINT "VendorBusinessVerificationHistory_verificationId_fkey"
  FOREIGN KEY ("verificationId") REFERENCES "VendorBusinessVerification"("id") ON DELETE CASCADE ON UPDATE CASCADE;
