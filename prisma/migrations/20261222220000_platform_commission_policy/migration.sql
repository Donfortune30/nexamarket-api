ALTER TABLE "StoreSettings"
ADD COLUMN "platformCommissionPercent" DECIMAL(5,2);

COMMENT ON COLUMN "StoreSettings"."platformCommissionPercent" IS
  'Admin-configured commission percentage applied to vendor product subtotals. NULL means settlement posting is not configured.';
