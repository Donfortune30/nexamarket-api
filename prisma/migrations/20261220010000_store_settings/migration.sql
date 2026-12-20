CREATE TABLE "StoreSettings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "storeName" TEXT NOT NULL DEFAULT 'NexaMarket',
  "tagline" TEXT NOT NULL DEFAULT 'Discover products from independent sellers',
  "description" VARCHAR(1000),
  "supportEmail" TEXT,
  "supportPhone" TEXT,
  "logoUrl" TEXT,
  "announcement" VARCHAR(240),
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StoreSettings_pkey" PRIMARY KEY ("id")
);
