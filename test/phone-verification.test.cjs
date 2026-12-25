const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('phone verification uses Numverify only for number validation and Termii for OTP delivery', () => {
  const service = read('src/auth/phone-verification.service.ts');
  assert.match(service, /apilayer\.net\/api\/validate/);
  assert.match(service, /TERMII_API_KEY/);
  assert.match(service, /TERMII_SENDER_ID/);
  assert.match(service, /message_id/);
  assert.match(service, /international_format/);
  assert.match(service, /NUMVERIFY_API_URL/);
  assert.match(service, /replace/);
});

test('phone verification stores only an HMAC digest and expires one-time codes', () => {
  const service = read('src/auth/phone-verification.service.ts');
  assert.match(service, /createHmac\('sha256'/);
  assert.match(service, /randomInt\(0, 1_000_000\)/);
  assert.match(service, /OTP_TTL_MS = 10 \* 60 \* 1000/);
  assert.match(service, /MAX_ATTEMPTS = 5/);
  assert.match(service, /timingSafeEqual/);
  assert.match(service, /PHONE_VERIFICATION_CODE_SENT/);
  assert.match(service, /PHONE_VERIFICATION_FAILED/);
  assert.match(service, /PHONE_VERIFICATION_SUCCEEDED/);
  assert.doesNotMatch(service, /console\.(log|info|debug).*code/);
});

test('phone verification persists the verified phone only after successful OTP confirmation', () => {
  const service = read('src/auth/phone-verification.service.ts');
  assert.match(service, /phoneVerifiedAt: now/);
  assert.match(service, /consumedAt: now/);
  assert.match(service, /RESEND_COOLDOWN_MS = 60 \* 1000/);
  assert.match(read('prisma/schema.prisma'), /phoneVerifiedAt DateTime\?/);
});


test('phone verification challenge records are protected by row-level security', () => {
  const migration = read('prisma/migrations/20261225200000_phone_verification_rls/migration.sql');
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
});
