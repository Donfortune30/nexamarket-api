CREATE TYPE "StoreContentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

CREATE TABLE "StoreContentPage" (
  "id" TEXT NOT NULL,
  "slug" VARCHAR(120) NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "summary" VARCHAR(320),
  "body" TEXT NOT NULL,
  "status" "StoreContentStatus" NOT NULL DEFAULT 'DRAFT',
  "seoTitle" VARCHAR(180),
  "seoDescription" VARCHAR(320),
  "createdById" TEXT,
  "updatedById" TEXT,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StoreContentPage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StoreContentPage_slug_key" ON "StoreContentPage"("slug");
CREATE INDEX "StoreContentPage_status_publishedAt_idx" ON "StoreContentPage"("status", "publishedAt");
CREATE INDEX "StoreContentPage_updatedAt_idx" ON "StoreContentPage"("updatedAt");
