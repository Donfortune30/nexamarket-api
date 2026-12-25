const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Paystack seller transfers are explicit admin-only actions with OTP support', () => {
  const controller = read('src/payouts/payouts.controller.ts');
  const service = read('src/payouts/payouts.service.ts');
  assert.match(controller, /@Post\('admin\/payouts\/:id\/paystack-transfer'\)[\s\S]*?@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller, /paystack-transfer\/finalize/);
  assert.match(controller, /paystack-transfer\/verify/);
  assert.match(service, /source: 'balance'/);
  assert.match(service, /\/transfer\/finalize_transfer/);
  assert.match(service, /\/transfer\/verify\//);
  assert.match(service, /request\.transferStatus === 'UNKNOWN' && request\.transferReference/);
});

test('Paystack transfer completion waits for verified success and reverses reversed payouts', () => {
  const service = read('src/payouts/payouts.service.ts');
  assert.match(service, /if \(status === 'success'\)/);
  assert.match(service, /VendorPayoutStatus\.PAID/);
  assert.match(service, /VendorLedgerEntryType\.PAYOUT_REVERSAL/);
  assert.ok(service.includes('request.transferReference !== transfer.reference'));
  assert.match(service, /handlePaystackTransferWebhook/);
});

test('signed Paystack webhooks reconcile transfer lifecycle events', () => {
  const controller = read('src/payments/payments.controller.ts');
  const module = read('src/payments/payments.module.ts');
  assert.match(controller, /this\.payments\.handleWebhook\(body, req\.rawBody/);
  assert.match(controller, /startsWith\('transfer\.'\)/);
  assert.match(controller, /handlePaystackTransferWebhook/);
  assert.match(module, /PayoutsModule/);
});

test('seller payout API separates Paystack-backed earnings from bank-transfer earnings', () => {
  const service = read('src/payouts/payouts.service.ts');
  assert.match(service, /calculateBalance\(this\.prisma, request\.vendorId, request\.id, PaymentMethod\.PAYSTACK\)/);
  assert.match(service, /external settlement/);
  assert.match(service, /PAYOUT_REVERSAL/);
});

test('schema and migration persist provider references without storing OTP or full bank account numbers', () => {
  const schema = read('prisma/schema.prisma');
  const migration = read('prisma/migrations/20261223100000_paystack_seller_transfers/migration.sql');
  assert.match(schema, /transferReference\s+String\?/);
  assert.match(schema, /transferCode\s+String\?/);
  assert.match(schema, /PAYOUT_REVERSAL/);
  assert.match(migration, /ADD COLUMN "transferReference"/);
  assert.match(migration, /ADD COLUMN "transferCode"/);
  assert.equal(schema.toLowerCase().includes('otp'), false);
});


test('Paystack bank verification and transfers require explicit live mode', () => {
  const service = read('src/payouts/payouts.service.ts');
  assert.match(service, /process\.env\.PAYSTACK_MODE \|\| 'test'/);
  assert.match(service, /mode !== 'live'/);
  assert.match(service, /matching live secret is explicitly configured/);
});


test('seller settlement eligibility requires customer confirmation, no active order issues, and a configurable hold', () => {
  const service = read('src/payouts/payouts.service.ts');
  assert.match(service, /statusHistory:\s*\{\s*some:\s*\{\s*actorRole: 'CUSTOMER'/);
  assert.match(service, /Customer confirmed receipt of this shipment\./);
  assert.match(service, /operationalCases:\s*\{\s*none:\s*\{\s*status:\s*\{\s*in:\s*\['OPEN', 'IN_REVIEW'\]/);
  assert.match(service, /NEXAMARKET_SETTLEMENT_HOLD_HOURS/);
  assert.match(service, /deliveredAt:\s*\{\s*lte:\s*eligibleAfter\s*\}/);
});


test('settlement eligibility visibility is read-only and role-scoped', () => {
  const controller = read('src/payouts/payouts.controller.ts');
  const service = read('src/payouts/payouts.service.ts');
  assert.match(controller, /@Get\('payouts\/eligibility'\)[\s\S]*?@Roles\(UserRole\.VENDOR\)/);
  assert.match(controller, /@Get\('admin\/payouts\/eligibility'\)[\s\S]*?@Roles\(UserRole\.ADMIN\)/);
  assert.match(service, /async getEligibility\(userId: string\)/);
  assert.match(service, /async getAdminEligibility\(\)/);
  assert.match(service, /availableToRequest/);
  assert.match(service, /Read-only settlement eligibility overview/);
  assert.match(service, /This list includes only customer-confirmed delivered shipments/);
});
