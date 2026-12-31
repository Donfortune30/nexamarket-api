CREATE TABLE "WebhookEventOutbox" (
  "id" TEXT NOT NULL,
  "eventId" VARCHAR(80) NOT NULL,
  "eventType" VARCHAR(100) NOT NULL,
  "payload" JSONB NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastError" VARCHAR(1000),
  "dispatchedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WebhookEventOutbox_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WebhookEventOutbox_eventId_key"
ON "WebhookEventOutbox"("eventId");
CREATE INDEX "WebhookEventOutbox_status_nextAttemptAt_idx"
ON "WebhookEventOutbox"("status", "nextAttemptAt");
CREATE INDEX "WebhookEventOutbox_createdAt_idx"
ON "WebhookEventOutbox"("createdAt");
