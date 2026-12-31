const test = require('node:test');
const assert = require('node:assert/strict');
const { PaymentsService } = require('../dist/payments/payments.service');

test('Nigeria gateway eligibility keeps Stripe and PayPal unavailable until supported adapters and merchant accounts exist', () => {
  const previous = {
    country: process.env.NEXAMARKET_MERCHANT_COUNTRY,
    stripeCountry: process.env.STRIPE_ACCOUNT_COUNTRY,
    paypalCountry: process.env.PAYPAL_ACCOUNT_COUNTRY,
  };
  process.env.NEXAMARKET_MERCHANT_COUNTRY = 'NG';
  delete process.env.STRIPE_ACCOUNT_COUNTRY;
  delete process.env.PAYPAL_ACCOUNT_COUNTRY;
  try {
    const result = new PaymentsService({}).gatewayEligibility();
    assert.equal(result.merchantCountry, 'NG');
    assert.equal(result.activeInternationalCardRoute, 'PAYSTACK');
    assert.equal(result.gateways.stripe.canEnable, false);
    assert.equal(result.gateways.stripe.status, 'ADAPTER_NOT_READY');
    assert.match(result.gateways.stripe.merchantEligibility, /qualifying Stripe-supported-country business entity/);
    assert.equal(result.gateways.paypal.canEnable, false);
    assert.equal(result.gateways.paypal.status, 'COUNTRY_RESTRICTED');
    assert.match(result.gateways.paypal.merchantEligibility, /send-only/);
    assert.match(result.gateways.paypal.nextAction, /Keep PayPal hidden/);
  } finally {
    if (previous.country === undefined) delete process.env.NEXAMARKET_MERCHANT_COUNTRY; else process.env.NEXAMARKET_MERCHANT_COUNTRY = previous.country;
    if (previous.stripeCountry === undefined) delete process.env.STRIPE_ACCOUNT_COUNTRY; else process.env.STRIPE_ACCOUNT_COUNTRY = previous.stripeCountry;
    if (previous.paypalCountry === undefined) delete process.env.PAYPAL_ACCOUNT_COUNTRY; else process.env.PAYPAL_ACCOUNT_COUNTRY = previous.paypalCountry;
  }
});
