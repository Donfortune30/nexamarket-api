import { Injectable, NotFoundException } from '@nestjs/common';
import { ProductStatus, VendorStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class WishlistService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const saved = await this.prisma.wishlistItem.findMany({
      where: {
        userId,
        product: {
          status: ProductStatus.ACTIVE,
          vendor: { status: VendorStatus.APPROVED },
        },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        product: {
          include: {
            vendor: { select: { id: true, name: true, slug: true } },
            category: { select: { id: true, name: true, slug: true } },
          },
        },
      },
    });
    return { items: saved.map(item => ({ savedAt: item.createdAt, product: item.product })) };
  }

  async status(userId: string, productId: string) {
    const item = await this.prisma.wishlistItem.findUnique({
      where: { userId_productId: { userId, productId } },
      select: { userId: true },
    });
    return { saved: Boolean(item) };
  }

  async save(userId: string, productId: string) {
    const product = await this.prisma.product.findFirst({
      where: {
        id: productId,
        status: ProductStatus.ACTIVE,
        vendor: { status: VendorStatus.APPROVED },
      },
      select: { id: true },
    });
    if (!product) throw new NotFoundException('This product is no longer available.');
    await this.prisma.wishlistItem.upsert({
      where: { userId_productId: { userId, productId } },
      create: { userId, productId },
      update: {},
    });
    return { saved: true };
  }

  async remove(userId: string, productId: string) {
    await this.prisma.wishlistItem.deleteMany({ where: { userId, productId } });
    return { saved: false };
  }
}
