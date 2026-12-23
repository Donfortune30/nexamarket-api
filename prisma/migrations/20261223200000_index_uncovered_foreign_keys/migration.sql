CREATE INDEX IF NOT EXISTS "ProductQuestion_answeredById_idx" ON public."ProductQuestion"("answeredById");
CREATE INDEX IF NOT EXISTS "SupportMessage_senderId_idx" ON public."SupportMessage"("senderId");
CREATE INDEX IF NOT EXISTS "VendorLedgerEntry_vendorOrderId_idx" ON public."VendorLedgerEntry"("vendorOrderId");
