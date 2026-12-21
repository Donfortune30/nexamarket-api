const test = require('node:test');
const assert = require('node:assert/strict');
const { OrdersService } = require('../dist/orders/orders.service');

test('seller fulfilment status changes create an actor-attributed history event', async () => {
  const history = [];
  let parentStatus;
  const resultOrder = { id: 'vendor-order-1', status: 'PROCESSING' };
  const tx = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    vendorOrder: {
      findFirst: async () => ({
        id: 'vendor-order-1', orderId: 'order-1', status: 'PENDING', items: [],
        order: { id: 'order-1', orderNumber: 'NXM-HISTORY', customerId: 'buyer-1', status: 'PENDING',
          payment: { status: 'SUCCESS', provider: 'PAYSTACK' } },
      }),
      updateMany: async () => ({ count: 1 }),
      findMany: async () => [{ status: 'PROCESSING' }],
      findUniqueOrThrow: async () => resultOrder,
    },
    vendorOrderStatusHistory: { create: async args => { history.push(args.data); return args.data; } },
    order: { updateMany: async args => { parentStatus = args.data.status; return { count: 1 }; } },
    notification: { create: async () => ({ id: 'notification-1' }) },
  };
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    $transaction: async (callback, options) => {
      assert.equal(options.isolationLevel, 'Serializable');
      return callback(tx);
    },
  };

  const updated = await new OrdersService(prisma).updateVendorStatus('seller-user-1', 'vendor-order-1', 'PROCESSING');
  assert.equal(updated.status, 'PROCESSING');
  assert.equal(parentStatus, 'PROCESSING');
  assert.deepEqual(history, [{
    vendorOrderId: 'vendor-order-1',
    fromStatus: 'PENDING',
    toStatus: 'PROCESSING',
    actorRole: 'VENDOR',
    changedById: 'seller-user-1',
  }]);
});
