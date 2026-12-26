import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProductStatus, VendorStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PriceDropAlertsService {
  constructor(private readonly prisma: PrismaService) {}

  private async getEligibleProduct(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: ProductStatus.ACTIVE, OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }], vendor: { status: VendorStatus.APPROVED } },
      select: { id: true, name: true, price: true, promotionPrice: true, promotionStartsAt: true, promotionEndsAt: true, currency: true },
    });
    if (!product) throw new NotFoundException('This product is not currently available for price alerts.');
    if (product.currency !== 'NGN') throw new BadRequestException('Price alerts currently support Nigerian naira products only.');
    return product;
  }

  private currentPrice(product: { price: Prisma.Decimal; promotionPrice: Prisma.Decimal | null; promotionStartsAt: Date | null; promotionEndsAt: Date | null }) {
    const now = new Date();
    const active = product.promotionPrice !== null && (!product.promotionStartsAt || product.promotionStartsAt <= now) && (!product.promotionEndsAt || product.promotionEndsAt > now);
    return active ? product.promotionPrice! : product.price;
  }

  async getStatus(userId: string, productId: string) {
    const subscription = await this.prisma.priceDropSubscription.findUnique({
      where: { userId_productId: { userId, productId } },
      select: { id: true, isActive: true, targetPrice: true, lastNotifiedPrice: true, createdAt: true, updatedAt: true },
    });
    return { subscribed: Boolean(subscription?.isActive), targetPrice: subscription?.targetPrice ?? null, lastNotifiedPrice: subscription?.lastNotifiedPrice ?? null };
  }

  async listForCustomer(userId: string) {
    const subscriptions = await this.prisma.priceDropSubscription.findMany({
      where: { userId, isActive: true }, orderBy: { updatedAt: 'desc' },
      include: { product: { select: { id: true, name: true, slug: true, price: true, promotionPrice: true, promotionStartsAt: true, promotionEndsAt: true, images: true, stock: true, currency: true, vendor: { select: { name: true, slug: true } } } } },
    });
    const now = new Date();
    return subscriptions.map(item => {
      const p = item.product;
      const promo = p.promotionPrice !== null && (!p.promotionStartsAt || p.promotionStartsAt <= now) && (!p.promotionEndsAt || p.promotionEndsAt > now);
      return { id: item.id, targetPrice: item.targetPrice, lastNotifiedPrice: item.lastNotifiedPrice, createdAt: item.createdAt, updatedAt: item.updatedAt, product: { ...p, currentPrice: promo ? p.promotionPrice : p.price } };
    });
  }

  async subscribe(userId: string, productId: string, input: Record<string, unknown>) {
    const product = await this.getEligibleProduct(productId);
    const currentPrice = this.currentPrice(product);
    let targetPrice: Prisma.Decimal | null = null;
    if (input.targetPrice !== undefined && input.targetPrice !== null && input.targetPrice !== '') {
      const value = Number(input.targetPrice);
      if (!Number.isFinite(value) || value <= 0) throw new BadRequestException('Target price must be a positive amount.');
      targetPrice = new Prisma.Decimal(value.toFixed(2));
      if (targetPrice.gte(currentPrice)) throw new BadRequestException('Target price must be lower than the current product price.');
    }
    const subscription = await this.prisma.priceDropSubscription.upsert({
      where: { userId_productId: { userId, productId } },
      create: { userId, productId, targetPrice, lastNotifiedPrice: null, isActive: true },
      update: { targetPrice, lastNotifiedPrice: null, isActive: true },
      select: { id: true, targetPrice: true, isActive: true },
    });
    return { subscribed: subscription.isActive, targetPrice: subscription.targetPrice, productName: product.name, message: 'Price alert activated. We will notify you in NexaMarket when the price drops.' };
  }

  async updateTarget(userId: string, productId: string, input: Record<string, unknown>) {
    const product = await this.getEligibleProduct(productId);
    const currentPrice = this.currentPrice(product);
    let targetPrice: Prisma.Decimal | null = null;
    if (input.targetPrice !== undefined && input.targetPrice !== null && input.targetPrice !== '') {
      const value = Number(input.targetPrice);
      if (!Number.isFinite(value) || value <= 0) throw new BadRequestException('Target price must be a positive amount.');
      targetPrice = new Prisma.Decimal(value.toFixed(2));
      if (targetPrice.gte(currentPrice)) throw new BadRequestException('Target price must be lower than the current product price.');
    }
    const changed = await this.prisma.priceDropSubscription.updateMany({
      where: { userId, productId, isActive: true },
      data: { targetPrice, lastNotifiedPrice: null },
    });
    if (changed.count !== 1) throw new NotFoundException('Your price alert is not active for this product.');
    return { subscribed: true, targetPrice, message: 'Your price alert target has been updated.' };
  }

  async unsubscribe(userId: string, productId: string) {
    await this.prisma.priceDropSubscription.deleteMany({ where: { userId, productId } });
    return { subscribed: false, message: 'Price alert cancelled.' };
  }

  async notifyPriceDropSubscribers(tx: Prisma.TransactionClient, productId: string, productName: string, previousPrice: Prisma.Decimal, nextPrice: Prisma.Decimal) {
    if (!nextPrice.lt(previousPrice)) return;
    const subscriptions = await tx.priceDropSubscription.findMany({
      where: { productId, isActive: true },
      select: { id: true, userId: true, targetPrice: true, lastNotifiedPrice: true },
    });
    for (const subscription of subscriptions) {
      const meetsTarget = subscription.targetPrice === null || nextPrice.lte(subscription.targetPrice);
      const isNewLow = subscription.lastNotifiedPrice === null || nextPrice.lt(subscription.lastNotifiedPrice);
      if (!meetsTarget || !isNewLow) continue;
      await tx.notification.create({
        data: {
          userId: subscription.userId,
          type: 'PRICE_DROP',
          title: 'A product on your watchlist is now cheaper',
          message: productName + ' has dropped to ₦' + Number(nextPrice).toLocaleString('en-NG') + '. Open the product to see the current offer.',
          href: '/products/' + productId,
        },
      });
      await tx.priceDropSubscription.update({ where: { id: subscription.id }, data: { lastNotifiedPrice: nextPrice } });
    }
  }
}
