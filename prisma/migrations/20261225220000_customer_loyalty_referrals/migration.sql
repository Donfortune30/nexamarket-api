ALTER TABLE "User"
  ADD COLUMN "referralCode" TEXT,
  ADD COLUMN "referredById" TEXT;

CREATE UNIQUE INDEX "User_referralCode_key" ON "User"("referralCode");
CREATE INDEX "User_referredById_createdAt_idx" ON "User"("referredById", "createdAt");

ALTER TABLE "User"
  ADD CONSTRAINT "User_referredById_fkey"
  FOREIGN KEY ("referredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "RewardProgram" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "pointsPerHundredNaira" INTEGER NOT NULL DEFAULT 1,
  "referrerBonusPoints" INTEGER NOT NULL DEFAULT 500,
  "referredBonusPoints" INTEGER NOT NULL DEFAULT 250,
  "redemptionEnabled" BOOLEAN NOT NULL DEFAULT false,
  "pointsPerNaira" INTEGER NOT NULL DEFAULT 0,
  "minimumRedemptionPoints" INTEGER NOT NULL DEFAULT 1000,
  "maximumRedemptionPercent" INTEGER NOT NULL DEFAULT 20,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RewardProgram_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RewardLedgerEntry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pointsDelta" INTEGER NOT NULL,
  "entryType" VARCHAR(40) NOT NULL,
  "sourceKey" VARCHAR(180) NOT NULL,
  "description" VARCHAR(500) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RewardLedgerEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RewardLedgerEntry_sourceKey_key" ON "RewardLedgerEntry"("sourceKey");
CREATE INDEX "RewardLedgerEntry_userId_createdAt_idx" ON "RewardLedgerEntry"("userId", "createdAt");
CREATE INDEX "RewardLedgerEntry_entryType_createdAt_idx" ON "RewardLedgerEntry"("entryType", "createdAt");

ALTER TABLE "RewardLedgerEntry"
  ADD CONSTRAINT "RewardLedgerEntry_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RewardProgram" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RewardProgram" FORCE ROW LEVEL SECURITY;
ALTER TABLE "RewardLedgerEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RewardLedgerEntry" FORCE ROW LEVEL SECURITY;

DO $body$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "RewardProgram", "RewardLedgerEntry" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "RewardProgram", "RewardLedgerEntry" FROM authenticated';
  END IF;
END
$body$;
