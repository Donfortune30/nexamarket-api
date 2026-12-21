ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailVerificationRequestedAt" TIMESTAMP(3);
ALTER TABLE "EmailVerificationToken" ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EmailVerificationToken" ADD COLUMN IF NOT EXISTS "issuedById" TEXT;
ALTER TABLE "VendorBusinessVerification" ALTER COLUMN "documentPath" DROP NOT NULL;
-- These records contain private seller verification data and are accessed only by the trusted API.
ALTER TABLE "EmailVerificationToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VendorBusinessVerification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VendorBusinessVerificationHistory" ENABLE ROW LEVEL SECURITY;
