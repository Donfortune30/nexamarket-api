ALTER TABLE "ApiGatewayKey"
  ADD COLUMN "minuteWindowStart" TIMESTAMP(3),
  ADD COLUMN "minuteWindowCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "quotaWindowStart" TIMESTAMP(3);
