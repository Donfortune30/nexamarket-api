ALTER TABLE "ApiGatewayKey" ADD CONSTRAINT "ApiGatewayKey_rateLimitPerMinute_check" CHECK ("rateLimitPerMinute" BETWEEN 1 AND 10000);
ALTER TABLE "ApiGatewayKey" ADD CONSTRAINT "ApiGatewayKey_monthlyQuota_check" CHECK ("monthlyQuota" IS NULL OR "monthlyQuota" BETWEEN 1 AND 100000000);
ALTER TABLE "ApiGatewayKey" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ApiGatewayWebhook" ENABLE ROW LEVEL SECURITY;
