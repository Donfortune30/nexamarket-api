const test = require('node:test');
const assert = require('node:assert/strict');
const { BadGatewayException } = require('@nestjs/common');
const { PaymentsService } = require('../dist/payments/payments.service');

const originalMode = process.env.PAYSTACK_MODE;
const originalSecret = process.env.PAYSTACK_SECRET_KEY;

test.afterEach(() => {
  if (originalMode === undefined) delete process.env.PAYSTACK_MODE;
  else process.env.PAYSTACK_MODE = originalMode;
  if (originalSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
  else process.env.PAYSTACK_SECRET_KEY = originalSecret;
});

test('Paystack defaults to test mode and accepts only a test secret', () => {
  delete process.env.PAYSTACK_MODE;
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_sandbox_key';
  assert.equal(new PaymentsService({}).secret, 'sk_test_sandbox_key');
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_production_key';
  assert.throws(() => new PaymentsService({}).secret,
    error => error instanceof BadGatewayException && error.message.includes('test mode'));
});

test('Paystack live mode requires explicit opt-in and a live secret', () => {
  process.env.PAYSTACK_MODE = 'live';
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_production_key';
  assert.equal(new PaymentsService({}).secret, 'sk_live_production_key');
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_sandbox_key';
  assert.throws(() => new PaymentsService({}).secret,
    error => error instanceof BadGatewayException && error.message.includes('live mode'));
});

test('invalid Paystack mode fails closed', () => {
  process.env.PAYSTACK_MODE = 'production';
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_production_key';
  assert.throws(() => new PaymentsService({}).secret,
    error => error instanceof BadGatewayException && error.message.includes('PAYSTACK_MODE'));
});
