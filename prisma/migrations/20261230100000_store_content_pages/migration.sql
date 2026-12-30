CREATE TYPE "StoreContentPageStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

CREATE TABLE "StoreContentPage" (
  "id" TEXT NOT NULL,
  "slug" VARCHAR(120) NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "summary" VARCHAR(500),
  "body" TEXT NOT NULL,
  "seoTitle" VARCHAR(180),
  "seoDescription" VARCHAR(320),
  "status" "StoreContentPageStatus" NOT NULL DEFAULT 'DRAFT',
  "publishedAt" TIMESTAMP(3),
  "createdById" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StoreContentPage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StoreContentPage_slug_key" ON "StoreContentPage"("slug");
CREATE INDEX "StoreContentPage_status_publishedAt_idx" ON "StoreContentPage"("status", "publishedAt");
CREATE INDEX "StoreContentPage_updatedAt_idx" ON "StoreContentPage"("updatedAt");
