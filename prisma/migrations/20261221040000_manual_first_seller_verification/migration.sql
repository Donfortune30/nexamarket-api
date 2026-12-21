ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailVerificationRequestedAt" TIMESTAMP(3);
ALTER TABLE "EmailVerificationToken" ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "VendorBusinessVerification" ALTER COLUMN "documentPath" DROP NOT NULL;
