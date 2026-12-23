const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac, timingSafeEqual } = require('node:crypto');

function totp(secret, counter) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0; const key = [];
  for (const char of secret) { value = (value << 5) | alphabet.indexOf(char); bits += 5; if (bits >= 8) { key.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', Buffer.from(key)).update(msg).digest();
  const offset = digest[digest.length - 1] & 15;
  const bin = ((digest[offset] & 127) << 24) | ((digest[offset + 1] & 255) << 16) | ((digest[offset + 2] & 255) << 8) | (digest[offset + 3] & 255);
  return String(bin % 1_000_000).padStart(6, '0');
}

test('RFC 6238 SHA-1 six-digit TOTP vector is deterministic', () => {
  // Base32 encoding of the RFC test secret "12345678901234567890".
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1), '287082');
});
test('TOTP codes are exactly six decimal digits', () => {
  assert.match(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1), /^\\d{6}$/);
});
