const test = require('node:test');
const assert = require('node:assert/strict');
const { PaymentsService } = require('../dist/payments/payments.service');

test('international card readiness explains Paystack approval without falsely claiming merchant activation', () => {
  const service = new PaymentsService({});
  const result = service.internationalCardReadiness();
  assert.equal(result.provider, 'PAYSTACK');
  assert.equal(result.checkoutCurrency, 'NGN');
  assert.deepEqual(result.supportedMerchantCurrencies, ['NGN', 'USD']);
  assert.equal(result.defaultSettlementCurrency, 'NGN');
  assert.equal(result.usdSettlement.status, 'NOT_VERIFIED');
  assert.match(result.usdSettlement.requires, /Zenith Bank USD domiciliary account/);
  assert.match(result.usdSettlement.adminAction, /Do not change NexaMarket order currency/);
  assert.deepEqual(result.supportedInternationalCardNetworks, ['Visa', 'Mastercard', 'Verve']);
  assert.equal(result.merchantApprovalRequired, true);
  assert.equal(result.merchantApprovalCanBeVerifiedByApi, false);
  assert.match(result.adminAction, /Accept international payments/);
  assert.match(result.customerCurrencyConversion, /cardholder currency/);
});
