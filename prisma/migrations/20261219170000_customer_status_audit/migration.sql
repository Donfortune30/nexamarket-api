CREATE TABLE "CustomerStatusHistory" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "fromActive" BOOLEAN NOT NULL,
  "toActive" BOOLEAN NOT NULL,
  "note" TEXT,
  "changedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerStatusHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CustomerStatusHistory_userId_createdAt_idx" ON "CustomerStatusHistory"("userId", "createdAt");
CREATE INDEX "CustomerStatusHistory_changedById_createdAt_idx" ON "CustomerStatusHistory"("changedById", "createdAt");
ALTER TABLE "CustomerStatusHistory" ADD CONSTRAINT "CustomerStatusHistory_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;