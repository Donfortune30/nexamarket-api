CREATE TYPE "MarketplaceAgreementType" AS ENUM ('CUSTOMER_TERMS', 'PRIVACY_POLICY', 'VENDOR_AGREEMENT');

ALTER TABLE "Vendor" ADD COLUMN "termsVersion" TEXT NOT NULL DEFAULT 'v1';

CREATE TABLE "MarketplaceAgreementAcceptance" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "agreementType" "MarketplaceAgreementType" NOT NULL,
  "version" VARCHAR(40) NOT NULL,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketplaceAgreementAcceptance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MarketplaceAgreementAcceptance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "MarketplaceAgreementAcceptance_userId_agreementType_version_key" ON "MarketplaceAgreementAcceptance"("userId", "agreementType", "version");
CREATE INDEX "MarketplaceAgreementAcceptance_agreementType_version_acceptedAt_idx" ON "MarketplaceAgreementAcceptance"("agreementType", "version", "acceptedAt");
CREATE INDEX "MarketplaceAgreementAcceptance_userId_acceptedAt_idx" ON "MarketplaceAgreementAcceptance"("userId", "acceptedAt");

-- Preserve the explicit acceptances already collected during customer registration and seller application.
INSERT INTO "MarketplaceAgreementAcceptance" ("id", "userId", "agreementType", "version", "acceptedAt")
SELECT 'legacy-customer-terms-' || md5(u."id"), u."id", 'CUSTOMER_TERMS'::"MarketplaceAgreementType", COALESCE(u."termsVersion", 'v1'), u."termsAcceptedAt"
FROM "User" u WHERE u."termsAcceptedAt" IS NOT NULL
ON CONFLICT ("userId", "agreementType", "version") DO NOTHING;

INSERT INTO "MarketplaceAgreementAcceptance" ("id", "userId", "agreementType", "version", "acceptedAt")
SELECT 'legacy-privacy-' || md5(u."id"), u."id", 'PRIVACY_POLICY'::"MarketplaceAgreementType", COALESCE(u."privacyVersion", 'v1'), u."privacyAcceptedAt"
FROM "User" u WHERE u."privacyAcceptedAt" IS NOT NULL
ON CONFLICT ("userId", "agreementType", "version") DO NOTHING;

INSERT INTO "MarketplaceAgreementAcceptance" ("id", "userId", "agreementType", "version", "acceptedAt")
SELECT 'legacy-vendor-' || md5(v."id"), v."ownerId", 'VENDOR_AGREEMENT'::"MarketplaceAgreementType", COALESCE(v."termsVersion", 'v1'), v."termsAcceptedAt"
FROM "Vendor" v
ON CONFLICT ("userId", "agreementType", "version") DO NOTHING;

ALTER TABLE "MarketplaceAgreementAcceptance" ENABLE ROW LEVEL SECURITY;
