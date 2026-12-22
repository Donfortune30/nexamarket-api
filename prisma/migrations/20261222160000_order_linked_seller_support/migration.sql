ALTER TABLE "SupportTicket" ADD COLUMN "vendorId" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN "vendorOrderId" TEXT;

CREATE UNIQUE INDEX "SupportTicket_vendorOrderId_key" ON "SupportTicket"("vendorOrderId");
CREATE INDEX "SupportTicket_vendorId_status_updatedAt_idx" ON "SupportTicket"("vendorId", "status", "updatedAt");

ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_vendorOrderId_fkey"
  FOREIGN KEY ("vendorOrderId") REFERENCES "VendorOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
