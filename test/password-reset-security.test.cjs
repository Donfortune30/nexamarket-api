const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('password reset tokens are hashed, expire, are single-use and attempt-limited', () => {
  const service = fs.readFileSync(path.join(root, 'src/auth/password-reset.service.ts'), 'utf8');
  assert.match(service, /createHmac/);
  assert.match(service, /randomBytes\(32\)/);
  assert.match(service, /30 \* 60_000/);
  assert.match(service, /attempts: \{ lt: 5 \}/);
  assert.match(service, /consumedAt: now/);
  assert.match(service, /authVersion: \{ increment: 1 \}/);
});

test('password reset requests do not disclose whether an account exists', () => {
  const service = fs.readFileSync(path.join(root, 'src/auth/password-reset.service.ts'), 'utf8');
  assert.match(service, /const generic = \{ message:/);
  assert.match(service, /if \(!user\?\.isActive\) return generic/);
  assert.match(service, /return generic/);
});

test('password changes invalidate all older access tokens', () => {
  const auth = fs.readFileSync(path.join(root, 'src/auth/auth.service.ts'), 'utf8');
  const guard = fs.readFileSync(path.join(root, 'src/auth/guards/jwt-auth.guard.ts'), 'utf8');
  assert.match(auth, /authVersion: \{ increment: 1 \}/);
  const sessions = fs.readFileSync(path.join(root, 'src/auth/auth-session.service.ts'), 'utf8');
  assert.match(sessions, /ver: authVersion/);
  assert.match(guard, /payload\.ver \?\? 0/);
  assert.match(guard, /account\.authVersion/);
});

test('password reset schema is migrated with a unique token hash and RLS', () => {
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
  const migration = fs.readFileSync(path.join(root, 'prisma/migrations/20261222193000_account_recovery_security/migration.sql'), 'utf8');
  assert.match(schema, /model PasswordResetToken/);
  assert.match(schema, /authVersion\s+Int\s+@default\(0\)/);
  assert.match(migration, /PasswordResetToken_tokenHash_key/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
});

test('password recovery endpoints are public but rate limited', () => {
  const controller = fs.readFileSync(path.join(root, 'src/auth/auth.controller.ts'), 'utf8');
  assert.match(controller, /@Public\(\)[\s\S]*?@Throttle\(\{ default: \{ limit: 3, ttl: 60_000 \} \}\)[\s\S]*?@Post\('password-reset\/request'\)/);
  assert.match(controller, /@Public\(\)[\s\S]*?@Throttle\(\{ default: \{ limit: 5, ttl: 60_000 \} \}\)[\s\S]*?@Post\('password-reset\/confirm'\)/);
});
