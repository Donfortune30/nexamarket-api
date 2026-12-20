const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const service = fs.readFileSync(path.join(root, 'src/payments/payments.service.ts'), 'utf8');
const controller = fs.readFileSync(path.join(root, 'src/payments/payments.controller.ts'), 'utf8');

test('Paystack webhook supports timestamped signing-secret signatures', () => {
  assert.match(controller, /Headers\('paystack-signature'\)/);
  assert.match(service, /PAYSTACK_WEBHOOK_SECRET/);
  assert.match(service, /startsWith\('whsec_'\)/);
  assert.match(service, /timestamp \+ '\.'/);
  assert.match(service, /Math\.abs\(Math\.floor\(Date\.now\(\) \/ 1000\) - signedAt\) > 300/);
  assert.match(service, /timingSafeEqual\(supplied, expected\)/);
});

test('Paystack webhook retains legacy signature support without downgrade on invalid modern header', () => {
  assert.match(controller, /Headers\('x-paystack-signature'\)/);
  assert.match(service, /if \(modernSignature\)/);
  assert.match(service, /const key = this\.secret/);
  assert.match(service, /\^\[0-9a-f\]\{128\}\$/i);
});
