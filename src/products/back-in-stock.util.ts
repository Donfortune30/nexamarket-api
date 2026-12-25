import { Prisma, ProductStatus, VendorStatus } from '@prisma/client';

export async function notifyBackInStockSubscribers(
  tx: Prisma.TransactionClient,
  productId: string,
): Promise<number> {
  const product = await tx.product.findFirst({
    where: {
      id: productId,
      stock: { gt: 0 },
      status: ProductStatus.ACTIVE,
      vendor: { status: VendorStatus.APPROVED },
    },
    select: { id: true, name: true },
  });
  if (!product) return 0;

  const subscriptions = await tx.backInStockSubscription.findMany({
    where: { productId, active: true },
    select: { userId: true },
  });
  if (!subscriptions.length) return 0;

  const notifiedAt = new Date();
  await tx.notification.createMany({
    data: subscriptions.map(subscription => ({
      userId: subscription.userId,
      type: 'BACK_IN_STOCK',
      title: 'A saved product is back in stock',
      message: `${product.name} is available again. You can return to the product page to place an order.`,
      href: `/products/${product.id}`,
    })),
  });
  await tx.backInStockSubscription.updateMany({
    where: { productId, active: true },
    data: { active: false, notifiedAt },
  });
  return subscriptions.length;
}
