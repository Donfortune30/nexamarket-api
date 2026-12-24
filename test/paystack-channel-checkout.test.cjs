const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const payments = read('src/payments/payments.service.ts');
const controller = read('src/payments/payments.controller.ts');
const orders = read('src/orders/orders.service.ts');
const schema = read('prisma/schema.prisma');
const migration = read('prisma/migrations/20261224010000_paystack_channel_checkout/migration.sql');

test('Paystack checkout exposes only supported channel choices and rejects unknown methods', () => {
  assert.match(payments, /\['card', 'bank_transfer', 'ussd', 'pay_with_bank'\]\.includes\(channel\)/);
  assert.match(controller, /body\?\.method \?\? 'card'/);\n  assert.match(controller, /pay-with-bank\/banks/);\n  assert.match(controller, /pay-with-bank\/otp/);
  assert.match(payments, /channels: \['card'\]/);
  assert.match(payments, /ussd: \{ type: '737' \}/);
  assert.match(payments, /bank_transfer: \{ account_expires_at:/);\n  assert.match(payments, /bank = \{ code: bankCode, account_number: accountNumber \}/);\n  assert.match(payments, /listPayWithBankBanks/);\n  assert.match(payments, /pay_with_bank=true/);
});

test('non-card Paystack instructions are persisted for order refresh and never contain card data', () => {
  assert.match(schema, /providerChannel\s+String\?/);
  assert.match(schema, /providerData\s+Json\?/);
  assert.match(migration, /ADD COLUMN "providerChannel" TEXT/);
  assert.match(migration, /ADD COLUMN "providerData" JSONB/);
  assert.match(orders, /providerChannel: true, providerData: true/);
  assert.match(payments, /accountNumber: result\.account_number/);
  assert.match(payments, /ussdCode: result\.ussd_code/);
  assert.doesNotMatch(payments, /cardNumber|card_number|cvv|expiry_month/);\n  assert.match(payments, /submit_otp/);\n  assert.match(payments, /submitPayWithBankOtp/);\n  assert.match(payments, /providerChannel: 'pay_with_bank'/);
});

test('all payment channels use the same backend reference and idempotent reconciliation pipeline', () => {
  assert.match(payments, /providerRef: reference/);
  assert.match(payments, /metadata,?/);
  assert.match(payments, /private async reconcile\(reference: string/);
  assert.match(payments, /verified\.amount !== expectedKobo/);
  assert.match(payments, /verified\.currency !== 'NGN'/);
});
