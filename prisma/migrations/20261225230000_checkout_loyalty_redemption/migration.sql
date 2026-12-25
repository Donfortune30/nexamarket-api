ALTER TABLE "Order"
  ADD COLUMN "rewardDiscount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN "pointsRedeemed" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_rewardDiscount_nonnegative_check" CHECK ("rewardDiscount" >= 0),
  ADD CONSTRAINT "Order_pointsRedeemed_nonnegative_check" CHECK ("pointsRedeemed" >= 0);
