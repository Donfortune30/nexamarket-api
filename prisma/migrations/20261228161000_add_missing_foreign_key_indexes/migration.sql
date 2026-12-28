-- Add covering indexes for foreign keys identified by the Supabase database linter.
-- These indexes improve joins and parent-row update/delete checks without changing data.
CREATE INDEX IF NOT EXISTS "Order_couponId_idx"
  ON public."Order" ("couponId");

CREATE INDEX IF NOT EXISTS "ReturnRequest_orderId_idx"
  ON public."ReturnRequest" ("orderId");

CREATE INDEX IF NOT EXISTS admin_render_environment_audit_admin_id_idx
  ON public.admin_render_environment_audit (admin_id);

CREATE INDEX IF NOT EXISTS admin_render_integrations_updated_by_id_idx
  ON public.admin_render_integrations (updated_by_id);
