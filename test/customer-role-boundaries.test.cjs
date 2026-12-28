const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'src');

function source(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

test('customer-owned address, cart and wishlist controllers reject other account roles', () => {
  for (const [file, route] of [
    ['addresses/addresses.controller.ts', 'addresses'],
    ['cart/cart.controller.ts', 'cart'],
    ['wishlist/wishlist.controller.ts', 'wishlist'],
  ]) {
    const code = source(file);
    assert.match(code, new RegExp(`@Controller\\('${route}'\\)\\s+@Roles\\(UserRole\\.CUSTOMER\\)`), file);
  }
});

test('customer order operations explicitly require the customer role', () => {
  const code = source('orders/orders.controller.ts');
  for (const [route, method] of [
    ["@Post()", 'create'],
    ["@Get()", 'list'],
    ["@Patch(':id/cancel')", 'cancelPendingOrder'],
    ["@Get(':id')", 'get'],
  ]) {
    const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(code, new RegExp(escaped + '\\s+@Roles\\(UserRole\\.CUSTOMER\\)\\s+' + method + '\\('), method);
  }
});

test('customer payment initiation and verification require the customer role', () => {
  const code = source('payments/payments.controller.ts');
  for (const [route, method] of [
    ["@Get('pay-with-bank/banks')", 'listPayWithBankBanks'],
    ["@Post('orders/:orderId/initialize')", 'initialize'],
    ["@Post('orders/:orderId/pay-with-bank/action')", 'submitPayWithBankAction'],
    ["@Post('orders/:orderId/pay-with-bank/otp')", 'submitPayWithBankOtp'],
    ["@Post('orders/:orderId/bank-transfer-reference')", 'submitTransferReference'],
    ["@Post('paystack/verify/:reference')", 'verify'],
  ]) {
    const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(code, new RegExp(escaped + '\\s+@Roles\\(UserRole\\.CUSTOMER\\)\\s+' + method + '\\('), method);
  }
});
