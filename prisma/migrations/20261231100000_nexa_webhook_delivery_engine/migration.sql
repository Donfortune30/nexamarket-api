ALTER TABLE "ApiGatewayWebhook"
ADD COLUMN "signingSecretCiphertext" TEXT;

CREATE TABLE "ApiGatewayWebhookDelivery" (
  "id" TEXT NOT NULL,
  "webhookId" TEXT NOT NULL,
  "eventId" VARCHAR(80) NOT NULL,
  "eventType" VARCHAR(100) NOT NULL,
  "payload" JSONB NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "responseStatus" INTEGER,
  "responseBody" VARCHAR(1000),
  "lastError" VARCHAR(1000),
  "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApiGatewayWebhookDelivery_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ApiGatewayWebhookDelivery_webhookId_fkey"
    FOREIGN KEY ("webhookId") REFERENCES "ApiGatewayWebhook"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ApiGatewayWebhookDelivery_webhookId_eventId_key"
ON "ApiGatewayWebhookDelivery"("webhookId", "eventId");
CREATE INDEX "ApiGatewayWebhookDelivery_status_nextAttemptAt_idx"
ON "ApiGatewayWebhookDelivery"("status", "nextAttemptAt");
CREATE INDEX "ApiGatewayWebhookDelivery_webhookId_createdAt_idx"
ON "ApiGatewayWebhookDelivery"("webhookId", "createdAt");
