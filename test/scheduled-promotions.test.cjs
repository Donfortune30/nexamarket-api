const test = require('node:test');
const assert = require('node:assert/strict');
const { ScheduledPromotionsService } = require('../dist/scheduled-promotions/scheduled-promotions.service');

test('processes due published promotions once and notifies price-drop subscribers', async () => {
  const due = [{
    id: 'product-1', name: 'Test product', price: 100,
    promotionPrice: 75,
  }];
  const calls = [];
  const prisma = {
    product: { findMany: async args => { calls.push(['findMany', args]); return due; } },
    $transaction: async callback => callback({
      product: { updateMany: async args => { calls.push(['claim', args]); return { count: 1 }; } },
    }),
  };
  const alerts = {
    notifyPriceDropSubscribers: async (...args) => { calls.push(['notify', ...args]); },
  };
  const now = new Date('2027-01-01T12:00:00.000Z');
  const result = await new ScheduledPromotionsService(prisma, alerts).processDuePromotions(now);
  assert.deepEqual(result, {
    checked: 1, activated: 1, notificationsProcessed: 1,
    processedAt: now.toISOString(),
  });
  assert.equal(calls.filter(call => call[0] === 'notify').length, 1);
  assert.equal(calls.find(call => call[0] === 'claim')[1].where.promotionNotifiedAt, null);
});

test('does not notify twice when another scheduler already claimed the promotion', async () => {
  let notifications = 0;
  const prisma = {
    product: { findMany: async () => [{ id: 'product-1', name: 'Test', price: 100, promotionPrice: 75 }] },
    $transaction: async callback => callback({
      product: { updateMany: async () => ({ count: 0 }) },
    }),
  };
  const alerts = { notifyPriceDropSubscribers: async () => { notifications += 1; } };
  const result = await new ScheduledPromotionsService(prisma, alerts).processDuePromotions();
  assert.equal(result.activated, 0);
  assert.equal(notifications, 0);
});
