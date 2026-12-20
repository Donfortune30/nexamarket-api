CREATE TYPE "ReviewStatus" AS ENUM ('APPROVED', 'HIDDEN');

ALTER TABLE "ProductReview" ADD COLUMN "status" "ReviewStatus" NOT NULL DEFAULT 'APPROVED';

CREATE TABLE "ProductReviewModerationHistory" (
  "id" TEXT NOT NULL,
  "reviewId" TEXT NOT NULL,
  "fromStatus" "ReviewStatus" NOT NULL,
  "toStatus" "ReviewStatus" NOT NULL,
  "note" TEXT,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductReviewModerationHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProductReview_status_createdAt_idx" ON "ProductReview"("status", "createdAt");
CREATE INDEX "ProductReviewModerationHistory_reviewId_createdAt_idx" ON "ProductReviewModerationHistory"("reviewId", "createdAt");
CREATE INDEX "ProductReviewModerationHistory_changedById_createdAt_idx" ON "ProductReviewModerationHistory"("changedById", "createdAt");

ALTER TABLE "ProductReviewModerationHistory" ADD CONSTRAINT "ProductReviewModerationHistory_reviewId_fkey"
  FOREIGN KEY ("reviewId") REFERENCES "ProductReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;
