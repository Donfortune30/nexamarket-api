CREATE TABLE IF NOT EXISTS admin_mfa_factors (
  user_id TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
  secret_enc TEXT,
  pending_secret_enc TEXT,
  pending_expires_at TIMESTAMP(3),
  enabled_at TIMESTAMP(3),
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS admin_mfa_recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMP(3),
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS admin_mfa_recovery_codes_user_unused_idx ON admin_mfa_recovery_codes(user_id, used_at);
CREATE TABLE IF NOT EXISTS admin_mfa_verified_sessions (
  auth_session_id TEXT PRIMARY KEY REFERENCES "AuthSession"("id") ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  expires_at TIMESTAMP(3) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS admin_mfa_verified_sessions_user_idx ON admin_mfa_verified_sessions(user_id, expires_at);
ALTER TABLE admin_mfa_factors ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_mfa_verified_sessions ENABLE ROW LEVEL SECURITY;
DO $mfa$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON admin_mfa_factors, admin_mfa_recovery_codes, admin_mfa_verified_sessions FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON admin_mfa_factors, admin_mfa_recovery_codes, admin_mfa_verified_sessions FROM authenticated';
  END IF;
END
$mfa$;
