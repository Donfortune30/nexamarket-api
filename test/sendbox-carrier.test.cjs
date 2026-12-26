const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const service = fs.readFileSync(path.join(root, 'src/shipping/sendbox-carrier.service.ts'), 'utf8');
const controller = fs.readFileSync(path.join(root, 'src/shipping/sendbox-carrier.controller.ts'), 'utf8');
const moduleFile = fs.readFileSync(path.join(root, 'src/shipping/shipping.module.ts'), 'utf8');
const env = fs.readFileSync(path.join(root, '.env.example'), 'utf8');

test('Sendbox adapter keeps API credentials server-side and defaults to staging', () => {
  assert.match(service, /SENDBOX_API_KEY/);
  assert.match(service, /sandbox\.staging\.sendbox\.co/);
  assert.match(service, /Authorization: key/);
  assert.doesNotMatch(controller, /SENDBOX_API_KEY/);
});

test('Sendbox supports quotes, booking and tracking through admin-only routes', () => {
  assert.match(controller, /@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller, /quotes/);
  assert.match(controller, /shipments\/:vendorOrderId/);
  assert.match(controller, /track/);
  assert.match(moduleFile, /SendboxCarrierController/);
  assert.match(moduleFile, /SendboxCarrierService/);
});

test('carrier booking only marks vendor orders shipped after Sendbox returns a tracking code', () => {
  assert.match(service, /if \(!code\)/);
  assert.match(service, /trackingNumber: code/);
  assert.match(service, /nextStatus = VendorOrderStatus\.SHIPPED/);
  assert.match(service, /providerStatus === 'drafted'/);
  assert.match(service, /requiresWalletFunding: providerStatus === 'drafted'/);
  assert.match(service, /already exists/);
});

test('tracking sync records delivery status history and does not regress terminal states', () => {
  assert.match(service, /VendorOrderStatus\.DELIVERED/);
  assert.match(service, /vendorOrderStatusHistory\.create/);
  assert.match(service, /order\.status === VendorOrderStatus\.DELIVERED/);
});

test('Sendbox environment variables are documented for protected configuration', () => {
  assert.match(env, /SENDBOX_API_KEY=/);
  assert.match(env, /SENDBOX_API_URL=https:\/\/sandbox\.staging\.sendbox\.co\/shipping/);
});

test('carrier booking requires successful payment or cash-on-delivery', () => {
  assert.match(service, /paymentMethod === 'CASH_ON_DELIVERY'/);
  assert.match(service, /payment\?\.status === 'SUCCESS'/);
  assert.match(service, /Shipment booking is allowed only after successful payment verification/);
});

test('drafted or pending Sendbox bookings do not falsely mark a parcel as shipped', () => {
  assert.match(service, /let nextStatus(?:: VendorOrderStatus)? = vendorOrder\.status/);
  assert.match(service, /providerStatus === 'drafted'/);
  assert.match(service, /Fund the Sendbox wallet/);
  assert.match(service, /providerStatus\.includes\('completed'\)/);
});

test('Sendbox callbacks use a secret URL and timing-safe authentication', () => {
  assert.match(service, /timingSafeEqual/);
  assert.match(service, /SENDBOX_WEBHOOK_SECRET/);
  assert.match(service, /payload\.callback_url/);
  assert.match(service, /Authenticated Sendbox callback/);
  assert.match(controller, /webhooks\/sendbox\/:token/);
  assert.match(controller, /@Public\(\)/);
});

test('Sendbox callback status reconciliation is idempotent and preserves terminal states', () => {
  assert.match(service, /order\.status === VendorOrderStatus\.DELIVERED \|\| order\.status === VendorOrderStatus\.CANCELLED/);
  assert.match(service, /if \(nextStatus && nextStatus !== order\.status\)/);
  assert.match(service, /actorRole: 'CARRIER'/);
});

test('Sendbox status exposes webhook readiness without exposing its secret', () => {
  assert.match(service, /webhookConfigured:/);
  assert.match(service, /SENDBOX_WEBHOOK_SECRET.*length >= 32/);
  assert.doesNotMatch(service, /return \{[^}]*webhookSecret[,}]/);
});

test('Sendbox pickup and in-delivery events advance fulfilment to shipped', () => {
  assert.match(service, /pickup_started/);
  assert.match(service, /pickup_completed/);
  assert.match(service, /in_delivery/);
});

test('Sendbox webhook secret is constrained to URL-safe characters before timing-safe comparison', () => {
  assert.match(service, /\^\[A-Za-z0-9_-\]\{32,256\}\$/);
});
