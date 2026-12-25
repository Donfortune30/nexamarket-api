CREATE TABLE "BackInStockSubscription" (
  "userId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "notifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BackInStockSubscription_pkey" PRIMARY KEY ("userId", "productId"),
  CONSTRAINT "BackInStockSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BackInStockSubscription_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "BackInStockSubscription_productId_active_createdAt_idx" ON "BackInStockSubscription"("productId", "active", "createdAt");
CREATE INDEX "BackInStockSubscription_userId_active_updatedAt_idx" ON "BackInStockSubscription"("userId", "active", "updatedAt");

ALTER TABLE public."BackInStockSubscription" ENABLE ROW LEVEL SECURITY;
