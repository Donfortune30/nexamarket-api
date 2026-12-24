CREATE TABLE "PaymentAttempt" (
  "id" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "providerRef" TEXT NOT NULL,
  "providerChannel" TEXT NOT NULL,
  "status" "PaymentStatus" NOT NULL DEFAULT 'INITIATED',
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "providerData" JSONB,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "PaymentAttempt" ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX "PaymentAttempt_providerRef_key" ON "PaymentAttempt"("providerRef");
CREATE INDEX "PaymentAttempt_paymentId_createdAt_idx" ON "PaymentAttempt"("paymentId", "createdAt");
CREATE INDEX "PaymentAttempt_status_createdAt_idx" ON "PaymentAttempt"("status", "createdAt");

ALTER TABLE "PaymentAttempt"
  ADD CONSTRAINT "PaymentAttempt_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "PaymentAttempt" (
  "id", "paymentId", "providerRef", "providerChannel", "status",
  "amount", "currency", "providerData", "verifiedAt", "createdAt", "updatedAt"
)
SELECT
  'legacy_' || md5("id" || ':' || "providerRef"),
  "id",
  "providerRef",
  COALESCE("providerChannel", 'card'),
  "status",
  "amount",
  "currency",
  "providerData",
  "verifiedAt",
  "createdAt",
  CURRENT_TIMESTAMP
FROM "Payment"
WHERE "provider" = 'PAYSTACK' AND "providerRef" IS NOT NULL
ON CONFLICT ("providerRef") DO NOTHING;
