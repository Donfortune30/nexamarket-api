CREATE TABLE IF NOT EXISTS admin_render_integrations (
  id text PRIMARY KEY,
  token_ciphertext text NOT NULL,
  updated_by_id text NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
ALTER TABLE admin_render_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_render_integrations FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS admin_render_environment_audit (
  id bigserial PRIMARY KEY,
  admin_id text NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
  action varchar(60) NOT NULL,
  service_id varchar(80),
  variable_key varchar(100),
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS admin_render_environment_audit_created_idx ON admin_render_environment_audit(created_at DESC);
ALTER TABLE admin_render_environment_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_render_environment_audit FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON admin_render_integrations, admin_render_environment_audit FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON admin_render_integrations, admin_render_environment_audit FROM authenticated';
  END IF;
END
$$;
