const test = require('node:test');
const assert = require('node:assert/strict');
const { PaymentsService } = require('../dist/payments/payments.service');

test('international card readiness explains Paystack approval without falsely claiming merchant activation', () => {
  const service = new PaymentsService({});
  const result = service.internationalCardReadiness();
  assert.equal(result.provider, 'PAYSTACK');
  assert.equal(result.checkoutCurrency, 'NGN');
  assert.deepEqual(result.supportedInternationalCardNetworks, ['Visa', 'Mastercard', 'Verve']);
  assert.equal(result.merchantApprovalRequired, true);
  assert.equal(result.merchantApprovalCanBeVerifiedByApi, false);
  assert.match(result.adminAction, /Accept international payments/);
  assert.match(result.customerCurrencyConversion, /cardholder currency/);
});
