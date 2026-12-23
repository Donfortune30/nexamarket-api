const test = require('node:test');
const assert = require('node:assert/strict');
const { StoreSettingsService } = require('../dist/store-settings/store-settings.service');

const originalSecret = process.env.PAYSTACK_SECRET_KEY;
const originalMfaKey = process.env.ADMIN_MFA_ENCRYPTION_KEY;
test.afterEach(() => {
  if (originalSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
  else process.env.PAYSTACK_SECRET_KEY = originalSecret;
  if (originalMfaKey === undefined) delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
  else process.env.ADMIN_MFA_ENCRYPTION_KEY = originalMfaKey;
});

function prismaFixture(settings, mfa = { total_admins: 1n, enrolled_admins: 0n }) {
  return {
    $transaction: async operations => Promise.all(operations),
    $queryRaw: async () => [mfa],
    storeSettings: { findUnique: async () => settings },
    vendor: { count: async ({ where }) => where.status === 'APPROVED' ? 2 : 1 },
    product: { count: async () => 4 },
    shippingRate: { findMany: async () => [
      { country: 'Nigeria', state: 'Rivers', city: null },
      { country: 'Nigeria', state: 'Rivers', city: 'Port Harcourt' },
      { country: 'Nigeria', state: 'Lagos', city: null },
    ] },
    order: { count: async () => 12 },
  };
}

test('launch readiness reports operational checks without exposing payment or bank secrets', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_private_value_must_not_be_returned';
  process.env.ADMIN_MFA_ENCRYPTION_KEY = 'a'.repeat(64);
  const service = new StoreSettingsService(prismaFixture({
    storeName: 'NexaMarket',
    supportEmail: 'support@example.test',
    supportPhone: null,
    bankName: 'Example Bank',
    bankAccountName: 'NexaMarket',
    bankAccountNumber: '0123456789',
    platformCommissionPercent: 2.5,
  }));
  const report = await service.getAdminLaunchReadiness();
  assert.equal(report.overallStatus, 'blocked');
  assert.deepEqual(report.summary, { readyChecks: 7, attentionChecks: 0, blockerChecks: 1, totalChecks: 8 });
  assert.deepEqual(report.supply, { approvedVendors: 2, pendingVendors: 1, activeProducts: 4, totalOrders: 12 });
  assert.deepEqual(report.delivery.countries, ['Nigeria']);
  assert.deepEqual(report.delivery.states, ['Lagos, Nigeria', 'Rivers, Nigeria']);
  assert.deepEqual(report.payments.availableMethods, ['PAYSTACK', 'BANK_TRANSFER', 'CASH_ON_DELIVERY']);
  assert.equal(report.commission.percentage, 2.5);
  assert.ok(report.checks.some(check => check.id === 'admin-mfa' && check.status === 'blocker'));
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes('sk_live_private_value_must_not_be_returned'), false);
  assert.equal(serialized.includes('0123456789'), false);
  assert.equal('bankAccountNumber' in report, false);
});

test('launch readiness marks missing catalogue and delivery coverage as blockers without assuming a commission rate', async () => {
  delete process.env.PAYSTACK_SECRET_KEY;
  process.env.ADMIN_MFA_ENCRYPTION_KEY = 'a'.repeat(64);
  const fixture = prismaFixture({
    storeName: 'NexaMarket',
    supportEmail: null,
    supportPhone: null,
    bankName: null,
    bankAccountName: null,
    bankAccountNumber: null,
    platformCommissionPercent: null,
  });
  fixture.vendor.count = async () => 0;
  fixture.product.count = async () => 0;
  fixture.shippingRate.findMany = async () => [];
  const report = await new StoreSettingsService(fixture).getAdminLaunchReadiness();
  assert.equal(report.overallStatus, 'blocked');
  assert.equal(report.summary.blockerChecks, 4);
  assert.equal(report.payments.paystackLiveConfigured, false);
  assert.equal(report.payments.bankTransferConfigured, false);
  assert.deepEqual(report.payments.availableMethods, ['CASH_ON_DELIVERY']);
  assert.equal(report.commission.configured, false);
  assert.equal(report.commission.percentage, null);
  assert.equal(report.supportContactConfigured, false);
  assert.ok(report.checks.some(check => check.id === 'commission-policy' && check.status === 'attention'));
  assert.ok(report.checks.some(check => check.id === 'admin-mfa' && check.status === 'blocker'));
});


test('launch readiness clears the MFA blocker only when every active administrator is enrolled and the encryption key exists', async () => {
  process.env.ADMIN_MFA_ENCRYPTION_KEY = 'b'.repeat(64);
  const report = await new StoreSettingsService(prismaFixture({
    storeName: 'NexaMarket', supportEmail: 'support@example.test', supportPhone: null,
    bankName: 'Example Bank', bankAccountName: 'NexaMarket', bankAccountNumber: '0123456789', platformCommissionPercent: 2.5,
  }, { total_admins: 2n, enrolled_admins: 2n })).getAdminLaunchReadiness();
  assert.equal(report.checks.find(check => check.id === 'admin-mfa').status, 'ready');
});
