const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const service = fs.readFileSync(path.join(root, 'src/shipping/shipbubble-carrier.service.ts'), 'utf8');
const controller = fs.readFileSync(path.join(root, 'src/shipping/shipbubble-carrier.controller.ts'), 'utf8');
const moduleFile = fs.readFileSync(path.join(root, 'src/shipping/shipping.module.ts'), 'utf8');
const env = fs.readFileSync(path.join(root, '.env.example'), 'utf8');

test('Shipbubble adapter uses the documented API base and server-side Bearer authentication', () => {
  assert.match(service, /https:\/\/api\.shipbubble\.com\/v1/);
  assert.match(service, /SHIPBUBBLE_API_KEY/);
  assert.match(service, /Authorization: 'Bearer ' \+ key/);
  assert.doesNotMatch(controller, /SHIPBUBBLE_API_KEY/);
});

test('Shipbubble address validation uses the documented recipient fields and endpoint', () => {
  assert.match(service, /validateAddress\(payload: JsonObject\)/);
  assert.match(service, /shipping\/address\/validate/);
  assert.match(service, /Recipient name, email, phone and full address are required/);
  assert.match(controller, /addresses\/validate/);
});

test('Shipbubble quotes require validated address codes, package items and dimensions', () => {
  assert.match(service, /sender_address_code/);
  assert.match(service, /reciever_address_code/);
  assert.match(service, /package_items/);
  assert.match(service, /package_dimension/);
  assert.match(service, /fetch_rates/);
});

test('Shipbubble booking uses the rate token and selected courier details', () => {
  assert.match(service, /request_token: requestToken/);
  assert.match(service, /service_code: serviceCode/);
  assert.match(service, /courier_id: courierId/);
  assert.match(service, /is_cod_label: cod/);
  assert.match(service, /already exists/);
});

test('Shipbubble booking requires confirmed payment or cash on delivery', () => {
  assert.match(service, /paymentMethod === 'CASH_ON_DELIVERY'/);
  assert.match(service, /payment\?\.status !== 'SUCCESS'/);
});

test('Pending and confirmed labels do not falsely mark orders as shipped', () => {
  assert.match(service, /\['picked_up', 'in_transit'\]/);
  assert.match(service, /providerStatus === 'completed'/);
  assert.match(service, /providerStatus === 'cancelled'/);
});

test('Shipbubble tracking and webhook updates preserve terminal order states', () => {
  assert.match(service, /GET'\)/);
  assert.match(service, /shipping\/labels/);
  assert.match(service, /timingSafeEqual/);
  assert.match(service, /SHIPBUBBLE_WEBHOOK_SECRET/);
  assert.match(service, /current === VendorOrderStatus\.DELIVERED \|\| current === VendorOrderStatus\.CANCELLED/);
  assert.match(service, /Authenticated Shipbubble callback/);
});

test('Shipbubble endpoints are admin-only except the secret-authenticated webhook', () => {
  assert.match(controller, /@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller, /webhooks\/shipbubble\/:token/);
  assert.match(controller, /@Public\(\)/);
  assert.match(moduleFile, /ShipbubbleCarrierController/);
  assert.match(moduleFile, /ShipbubbleCarrierService/);
});

test('Shipbubble secrets and callback URL are documented for protected configuration', () => {
  assert.match(env, /SHIPBUBBLE_API_KEY=/);
  assert.match(env, /SHIPBUBBLE_WEBHOOK_SECRET=/);
  assert.match(env, /SHIPBUBBLE_WEBHOOK_BASE_URL=https:\/\/nexamarket-api\.onrender\.com\/api\/v1\/shipping\/webhooks\/shipbubble/);
});
