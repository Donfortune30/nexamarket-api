const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../src/vendors/vendors.service.ts'), 'utf8');

test('seller dashboard exposes evidence-based performance indicators', () => {
  assert.match(source, /performanceWindowStart/);
  assert.match(source, /completedVendorOrders/);
  assert.match(source, /deliveredVendorOrders/);
  assert.match(source, /returnRequests/);
  assert.match(source, /reviewSummary/);
  assert.match(source, /scoreStatus:\s*hasPerformanceSample\s*\?\s*'READY'\s*:\s*'BUILDING_DATA'/);
  assert.match(source, /completedVendorOrders >= 5 && reviewSummary\._count\._all >= 3/);
  assert.match(source, /scoreNote: 'The score is an operational indicator/);
  assert.match(source, /does not determine payouts or account status/);
});


test('seller dashboard ranks product performance using only successful paid non-cancelled orders', () => {
  assert.match(source, /orderItem\.groupBy\(\{[\s\S]*by: \['productId'\]/);
  assert.match(source, /payment: \{ is: \{ status: PaymentStatus\.SUCCESS \} \}/);
  assert.match(source, /status: \{ notIn: \[OrderStatus\.CANCELLED, OrderStatus\.REFUNDED\] \}/);
  assert.match(source, /productPerformance: \{ periodDays: 30, topProducts \}/);
  assert.match(source, /unitsSold: item\._sum\.quantity/);
  assert.match(source, /grossSales: Number\(item\._sum\.lineTotal/);
  assert.match(source, /\.slice\(0, 10\)/);
});
