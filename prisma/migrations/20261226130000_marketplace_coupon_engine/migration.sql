CREATE TYPE "CouponDiscountType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');

CREATE TABLE "Coupon" (
  "id" TEXT NOT NULL,
  "code" VARCHAR(40) NOT NULL,
  "description" VARCHAR(300),
  "discountType" "CouponDiscountType" NOT NULL,
  "discountValue" DECIMAL(14,2) NOT NULL,
  "maxDiscount" DECIMAL(14,2),
  "minOrderValue" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "usageLimit" INTEGER,
  "perCustomerLimit" INTEGER NOT NULL DEFAULT 1,
  "usedCount" INTEGER NOT NULL DEFAULT 0,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT NOT NULL,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Coupon_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Coupon_discountValue_positive_check" CHECK ("discountValue" > 0),
  CONSTRAINT "Coupon_maxDiscount_positive_check" CHECK ("maxDiscount" IS NULL OR "maxDiscount" > 0),
  CONSTRAINT "Coupon_minOrderValue_nonnegative_check" CHECK ("minOrderValue" >= 0),
  CONSTRAINT "Coupon_usageLimit_positive_check" CHECK ("usageLimit" IS NULL OR "usageLimit" > 0),
  CONSTRAINT "Coupon_perCustomerLimit_positive_check" CHECK ("perCustomerLimit" > 0),
  CONSTRAINT "Coupon_usedCount_nonnegative_check" CHECK ("usedCount" >= 0),
  CONSTRAINT "Coupon_date_range_check" CHECK ("endsAt" > "startsAt")
);

CREATE UNIQUE INDEX "Coupon_code_key" ON "Coupon"("code");
CREATE INDEX "Coupon_isActive_startsAt_endsAt_idx" ON "Coupon"("isActive", "startsAt", "endsAt");
CREATE INDEX "Coupon_createdAt_idx" ON "Coupon"("createdAt");

CREATE TYPE "CouponRedemptionStatus" AS ENUM ('APPLIED', 'RELEASED');

CREATE TABLE "CouponRedemption" (
  "id" TEXT NOT NULL,
  "couponId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "discountAmount" DECIMAL(14,2) NOT NULL,
  "status" "CouponRedemptionStatus" NOT NULL DEFAULT 'APPLIED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CouponRedemption_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CouponRedemption_discountAmount_positive_check" CHECK ("discountAmount" > 0),
  CONSTRAINT "CouponRedemption_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CouponRedemption_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CouponRedemption_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CouponRedemption_orderId_key" ON "CouponRedemption"("orderId");
CREATE UNIQUE INDEX "CouponRedemption_couponId_userId_orderId_key" ON "CouponRedemption"("couponId", "userId", "orderId");
CREATE INDEX "CouponRedemption_couponId_createdAt_idx" ON "CouponRedemption"("couponId", "createdAt");
CREATE INDEX "CouponRedemption_userId_createdAt_idx" ON "CouponRedemption"("userId", "createdAt");

ALTER TABLE "Order"
  ADD COLUMN "couponId" TEXT,
  ADD COLUMN "couponCode" VARCHAR(40),
  ADD COLUMN "couponDiscount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD CONSTRAINT "Order_couponDiscount_nonnegative_check" CHECK ("couponDiscount" >= 0),
  ADD CONSTRAINT "Order_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Coupon" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CouponRedemption" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "Coupon" FROM PUBLIC;
REVOKE ALL ON TABLE "CouponRedemption" FROM PUBLIC;
DO $
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "Coupon" FROM anon';
    EXECUTE 'REVOKE ALL ON TABLE "CouponRedemption" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "Coupon" FROM authenticated';
    EXECUTE 'REVOKE ALL ON TABLE "CouponRedemption" FROM authenticated';
  END IF;
END
$;
