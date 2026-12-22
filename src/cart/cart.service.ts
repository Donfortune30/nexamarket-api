import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProductStatus, VendorStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const cartInclude = {
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      product: {
        include: {
          vendor: { select: { id: true, name: true, slug: true, status: true } },
          category: { select: { id: true, name: true, slug: true } },
        },
      },
    },
  },
};

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string) {
    const cart = await this.prisma.cart.upsert({
      where: { userId }, create: { userId }, update: {}, include: cartInclude,
    });
    return {
      items: cart.items
        .filter(item => item.product.status === ProductStatus.ACTIVE && item.product.vendor.status === VendorStatus.APPROVED && (!item.product.publishAt || item.product.publishAt <= new Date()))
        .map(item => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.product.promotionPrice != null && (!item.product.promotionStartsAt || item.product.promotionStartsAt <= new Date()) && (!item.product.promotionEndsAt || item.product.promotionEndsAt > new Date()) ? item.product.promotionPrice : item.product.price,
          lineTotal: (item.product.promotionPrice != null && (!item.product.promotionStartsAt || item.product.promotionStartsAt <= new Date()) && (!item.product.promotionEndsAt || item.product.promotionEndsAt > new Date()) ? item.product.promotionPrice : item.product.price).mul(item.quantity),
          product: item.product,
          availableStock: item.product.stock,
          unavailable: item.product.stock < item.quantity,
        })),
    };
  }

  async add(userId: string, productId: string, quantity: number) {
    try {
      await this.prisma.$transaction(async tx => {
        const product = await tx.product.findFirst({
          where: { id: productId, status: ProductStatus.ACTIVE, OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }], vendor: { status: VendorStatus.APPROVED } },
          select: { id: true, stock: true },
        });
        if (!product) throw new NotFoundException('This product is no longer available.');
        const cart = await tx.cart.upsert({
          where: { userId }, create: { userId }, update: {}, select: { id: true },
        });
        const existing = await tx.cartItem.findUnique({
          where: { cartId_productId: { cartId: cart.id, productId } },
          select: { quantity: true },
        });
        const nextQuantity = (existing?.quantity ?? 0) + quantity;
        if (nextQuantity > product.stock) {
          throw new ConflictException(product.stock === 0 ? 'This product is out of stock.' : `Only ${product.stock} item(s) are currently available.`);
        }
        await tx.cartItem.upsert({
          where: { cartId_productId: { cartId: cart.id, productId } },
          create: { cartId: cart.id, productId, quantity: nextQuantity },
          update: { quantity: nextQuantity },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Your cart changed at the same time. Please try again.');
      }
      throw error;
    }
    return this.get(userId);
  }

  async update(userId: string, productId: string, quantity: number) {
    const cart = await this.prisma.cart.findUnique({ where: { userId }, select: { id: true } });
    if (!cart) throw new NotFoundException('Cart item was not found.');
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: ProductStatus.ACTIVE, OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }], vendor: { status: VendorStatus.APPROVED } },
      select: { stock: true },
    });
    if (!product) throw new NotFoundException('This product is no longer available.');
    if (quantity > product.stock) throw new ConflictException(`Only ${product.stock} item(s) are currently available.`);
    const changed = await this.prisma.cartItem.updateMany({
      where: { cartId: cart.id, productId }, data: { quantity },
    });
    if (changed.count !== 1) throw new NotFoundException('Cart item was not found.');
    return this.get(userId);
  }

  async remove(userId: string, productId: string) {
    await this.prisma.cartItem.deleteMany({ where: { cart: { userId }, productId } });
    return this.get(userId);
  }

  async clear(userId: string) {
    await this.prisma.cartItem.deleteMany({ where: { cart: { userId } } });
    return { items: [] };
  }
}
