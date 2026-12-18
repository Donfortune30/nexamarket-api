ALTER TABLE "User"
  ADD COLUMN "preferredLanguage" TEXT NOT NULL DEFAULT 'en',
  ADD COLUMN "preferredCurrency" TEXT NOT NULL DEFAULT 'NGN';

ALTER TABLE "User"
  ADD CONSTRAINT "User_preferredLanguage_check"
    CHECK ("preferredLanguage" IN ('en', 'ha', 'yo', 'ig', 'fr')),
  ADD CONSTRAINT "User_preferredCurrency_check"
    CHECK ("preferredCurrency" IN ('NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR', 'CAD'));
