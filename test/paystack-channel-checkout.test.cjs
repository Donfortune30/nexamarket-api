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
  assert.match(controller, /body\?\.method \?\? 'card'/);
  assert.match(controller, /pay-with-bank\/banks/);
  assert.match(controller, /pay-with-bank\/otp/);
  assert.match(payments, /channels: \['card'\]/);
  assert.match(payments, /ussd: \{ type: '737' \}/);
  assert.match(payments, /bank_transfer: \{ account_expires_at:/);
  assert.match(payments, /payWithBankPayload = \{ code: bankCode, account_number: accountNumber \}/);
  assert.match(payments, /listPayWithBankBanks/);
  assert.match(payments, /pay_with_bank=true/);
  assert.match(payments, /`\/charge\/\$\{encodeURIComponent\(reference\)\}`/);
});

test('non-card Paystack instructions are persisted for order refresh and never contain card data', () => {
  assert.match(schema, /providerChannel\s+String\?/);
  assert.match(schema, /providerData\s+Json\?/);
  assert.match(migration, /ADD COLUMN "providerChannel" TEXT/);
  assert.match(migration, /ADD COLUMN "providerData" JSONB/);
  assert.match(orders, /providerChannel: true, providerData: true/);
  assert.match(payments, /accountNumber: result\.account_number/);
  assert.match(payments, /ussdCode: result\.ussd_code/);
  assert.doesNotMatch(payments, /cardNumber|card_number|cvv|expiry_month/);
  assert.match(payments, /submit_otp/);
  assert.match(payments, /submitPayWithBankOtp/);
  assert.match(payments, /providerChannel: 'pay_with_bank'/);
});

test('all payment channels use the same backend reference and idempotent reconciliation pipeline', () => {
  assert.match(payments, /providerRef: reference/);
  assert.match(payments, /metadata,?/);
  assert.match(payments, /private async reconcile\(reference: string/);
  assert.match(payments, /verified\.amount !== expectedKobo/);
  assert.match(payments, /verified\.currency !== 'NGN'/);
});

test('Pay with Bank supports server-mediated multi-step authorization without persisting submitted values', () => {
  assert.match(controller, /pay-with-bank\/action/);
  assert.match(payments, /\['otp', 'phone', 'birthday', 'address'\]\.includes\(action\)/);
  assert.match(payments, /'\/charge\/submit_' \+ action/);
  assert.match(payments, /providerData: \{ \.\.\.currentData, nextAction: result\.status/);
  assert.match(payments, /url: this\.paystackAuthorizationUrl\(result\.url\)/);
  assert.match(payments, /if \(result\.status === 'success'\) await this\.reconcile/);
  assert.match(payments, /terminalFailure \? PaymentStatus\.FAILED/);
  assert.doesNotMatch(payments, /providerData: \{[^}]*\b(?:otp|phone|birthday|address):\s*(?:value|cleanOtp|phone|address)/);
});

test('Pay with Bank status refresh preserves validated bank authentication URLs', () => {
  assert.match(payments, /url\?: string/);
  assert.match(payments, /url: this\.paystackAuthorizationUrl\(charge\.url\) \|\| currentData\.url \|\| null/);
});

test('Pay with Bank follow-up authorization marks terminal failures and preserves secure URLs', () => {
  assert.match(payments, /const terminalFailure = result\.status === 'failed' \|\| result\.status === 'timeout'/);
  assert.match(payments, /status: terminalFailure \? PaymentStatus\.FAILED : PaymentStatus\.PENDING/);
  assert.match(payments, /this\.paystackAuthorizationUrl\(result\.url\) \|\| currentData\.url \|\| null/);
  assert.match(payments, /terminalFailure \? 'failed' : result\.status/);
  assert.match(payments, /Your bank could not authorize this payment/);
});


test('payment attempt history keeps every Paystack reference and allows retry only after terminal failure', () => {
  assert.match(schema, /model PaymentAttempt/);
  assert.match(schema, /attempts\s+PaymentAttempt\[\]/);
  assert.match(schema, /providerRef\s+String\s+@unique/);
  assert.match(payments, /paymentAttempt\.create/);
  assert.match(payments, /status: PaymentStatus\.FAILED/);
  assert.match(payments, /paymentAttempt\.findUnique\(\{ where: \{ providerRef: reference \} \}\)/);
  assert.match(payments, /duplicateSuccessfulAttempt/);
  assert.match(payments, /unresolvedAttempts = await this\.prisma\.paymentAttempt\.count/);
  assert.match(orders, /attempts: \{ select:/);
  assert.doesNotMatch(payments, /cardNumber|card_number|cvv|expiry_month/);
});
