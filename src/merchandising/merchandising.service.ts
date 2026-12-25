import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ProductStatus, VendorStatus, Prisma, OrderStatus, PaymentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MerchandisingService {
  constructor(private readonly prisma: PrismaService) {}

  private date(value: unknown, field: string, optional = false): Date | null {
    if (optional && (value === undefined || value === null || value === '')) return null;
    if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new BadRequestException(`${field} must be a valid ISO date.`);
    return new Date(value);
  }

  private text(value: unknown, field: string, max = 120): string {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new BadRequestException(`${field} is required and must be at most ${max} characters.`);
    return value.trim();
  }

  private async eligibleProduct(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: ProductStatus.ACTIVE, OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }], vendor: { status: VendorStatus.APPROVED } },
      select: { id: true, name: true, price: true, stock: true, currency: true },
    });
    if (!product) throw new BadRequestException('Choose an active product from an approved seller.');
    return product;
  }

  async listFeatured() {
    const now = new Date();
    return this.prisma.featuredPlacement.findMany({
      where: { isActive: true, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }], product: { status: ProductStatus.ACTIVE, OR: [{ publishAt: null }, { publishAt: { lte: now } }], vendor: { status: VendorStatus.APPROVED } } },
      orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
      take: 24,
      include: { product: { include: { vendor: { select: { name: true, slug: true } }, category: { select: { name: true, slug: true } } } } },
    });
  }

  async listFlashSalesPublic() {
    const now = new Date();
    const campaigns = await this.prisma.flashSale.findMany({
      where: { isActive: true, startsAt: { lte: now }, endsAt: { gt: now } },
      orderBy: [{ endsAt: 'asc' }, { startsAt: 'desc' }],
      take: 20,
      include: {
        items: {
          where: { product: { status: ProductStatus.ACTIVE, stock: { gt: 0 }, OR: [{ publishAt: null }, { publishAt: { lte: now } }], vendor: { status: VendorStatus.APPROVED } } },
          include: { product: { include: { vendor: { select: { name: true, slug: true } }, category: { select: { name: true, slug: true } } } } },
        },
      },
    });
    return campaigns.map(campaign => ({
      id: campaign.id,
      title: campaign.title,
      description: campaign.description,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      items: campaign.items
        .filter(item => item.soldQuantity < item.quantityLimit && item.salePrice.lt(item.product.price))
        .map(item => ({
          id: item.id,
          salePrice: item.salePrice,
          quantityRemaining: Math.min(item.quantityLimit - item.soldQuantity, item.product.stock),
          product: item.product,
        })),
    })).filter(campaign => campaign.items.length > 0);
  }

  async listRecommendations(customerId: string) {
    const purchaseLines = await this.prisma.orderItem.findMany({
      where: { order: { customerId, status: { in: [OrderStatus.PAID, OrderStatus.PROCESSING, OrderStatus.SHIPPED, OrderStatus.DELIVERED] }, payment: { is: { status: PaymentStatus.SUCCESS } } } },
      select: { productId: true, product: { select: { categoryId: true } } },
      take: 500,
    });
    const purchasedIds = [...new Set(purchaseLines.map(line => line.productId))];
    const categoryIds = [...new Set(purchaseLines.map(line => line.product.categoryId).filter((id): id is string => Boolean(id)))];
    const available = {
      status: ProductStatus.ACTIVE,
      OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }],
      stock: { gt: 0 },
      vendor: { status: VendorStatus.APPROVED },
      ...(purchasedIds.length ? { id: { notIn: purchasedIds } } : {}),
    } satisfies Prisma.ProductWhereInput;
    let items = categoryIds.length ? await this.prisma.product.findMany({
      where: { ...available, categoryId: { in: categoryIds } },
      orderBy: [{ updatedAt: 'desc' }],
      take: 8,
      include: { vendor: { select: { name: true, slug: true } }, category: { select: { name: true, slug: true } } },
    }) : [];
    let basis = categoryIds.length ? 'purchase_categories' : 'popular_products';
    if (items.length < 8) {
      const popular = await this.prisma.orderItem.groupBy({
        by: ['productId'],
        where: {
          order: { customerId: { not: customerId }, status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] }, payment: { is: { status: PaymentStatus.SUCCESS } } },
          product: { status: ProductStatus.ACTIVE, stock: { gt: 0 }, OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }], vendor: { status: VendorStatus.APPROVED } },
          ...(purchasedIds.length ? { productId: { notIn: purchasedIds } } : {}),
        },
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 16,
      });
      const existingIds = new Set(items.map(item => item.id));
      const popularIds = popular.map(item => item.productId).filter(id => !existingIds.has(id));
      if (popularIds.length) {
        const popularProducts = await this.prisma.product.findMany({
          where: { ...available, id: { in: popularIds } },
          include: { vendor: { select: { name: true, slug: true } }, category: { select: { name: true, slug: true } } },
        });
        const byId = new Map(popularProducts.map(item => [item.id, item]));
        items = [...items, ...popularIds.map(id => byId.get(id)).filter((item): item is NonNullable<typeof item> => Boolean(item))].slice(0, 8);
      }
      if (items.length === 0) basis = 'popular_products';
    }
    if (items.length === 0) {
      items = await this.prisma.product.findMany({
        where: available,
        orderBy: [{ createdAt: 'desc' }],
        take: 8,
        include: { vendor: { select: { name: true, slug: true } }, category: { select: { name: true, slug: true } } },
      });
      basis = 'new_arrivals';
    }
    return { items, basis };
  }

  async listAdminFeatured() {
    return this.prisma.featuredPlacement.findMany({
      orderBy: [{ isActive: 'desc' }, { startsAt: 'desc' }],
      take: 100,
      include: { product: { select: { id: true, name: true, price: true, stock: true, status: true } }, history: { orderBy: { createdAt: 'desc' }, take: 10 } },
    });
  }

  async createFeatured(adminId: string, body: Record<string, unknown>) {
    const productId = this.text(body.productId, 'productId', 100);
    await this.eligibleProduct(productId);
    const startsAt = this.date(body.startsAt, 'startsAt')!;
    const endsAt = this.date(body.endsAt, 'endsAt', true);
    if (endsAt && endsAt <= startsAt) throw new BadRequestException('endsAt must be after startsAt.');
    const position = body.position === undefined ? 0 : Number(body.position);
    if (!Number.isInteger(position) || position < 0 || position > 1000) throw new BadRequestException('position must be an integer from 0 to 1000.');
    return this.prisma.$transaction(async tx => {
      const placement = await tx.featuredPlacement.create({
        data: { title: this.text(body.title, 'title'), productId, startsAt, endsAt, position, isActive: body.isActive !== false, createdById: adminId },
      });
      await tx.featuredPlacementHistory.create({ data: { placementId: placement.id, action: 'CREATED', changedById: adminId, details: { title: placement.title, productId, position } } });
      return placement;
    });
  }

  async updateFeatured(adminId: string, id: string, body: Record<string, unknown>) {
    const current = await this.prisma.featuredPlacement.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Featured placement not found.');
    const startsAt = body.startsAt === undefined ? current.startsAt : this.date(body.startsAt, 'startsAt')!;
    const endsAt = body.endsAt === undefined ? current.endsAt : this.date(body.endsAt, 'endsAt', true);
    if (endsAt && endsAt <= startsAt) throw new BadRequestException('endsAt must be after startsAt.');
    const position = body.position === undefined ? current.position : Number(body.position);
    if (!Number.isInteger(position) || position < 0 || position > 1000) throw new BadRequestException('position must be an integer from 0 to 1000.');
    const data = {
      ...(body.title !== undefined ? { title: this.text(body.title, 'title') } : {}),
      ...(body.productId !== undefined ? { productId: (await this.eligibleProduct(this.text(body.productId, 'productId', 100))).id } : {}),
      startsAt, endsAt, position,
      ...(typeof body.isActive === 'boolean' ? { isActive: body.isActive } : {}),
      updatedById: adminId,
    };
    return this.prisma.$transaction(async tx => {
      const updated = await tx.featuredPlacement.update({ where: { id }, data });
      await tx.featuredPlacementHistory.create({ data: { placementId: id, action: 'UPDATED', changedById: adminId, details: { title: updated.title, productId: updated.productId, position: updated.position, startsAt: updated.startsAt.toISOString(), endsAt: updated.endsAt?.toISOString() ?? null, isActive: updated.isActive } } });
      return updated;
    });
  }

  async listFlashSales() {
    return this.prisma.flashSale.findMany({
      orderBy: [{ startsAt: 'desc' }],
      take: 100,
      include: { items: { include: { product: { select: { id: true, name: true, price: true, stock: true, status: true } } } }, history: { orderBy: { createdAt: 'desc' }, take: 10 } },
    });
  }

  async createFlashSale(adminId: string, body: Record<string, unknown>) {
    const title = this.text(body.title, 'title');
    const startsAt = this.date(body.startsAt, 'startsAt')!;
    const endsAt = this.date(body.endsAt, 'endsAt')!;
    if (endsAt <= startsAt) throw new BadRequestException('Flash sale end must be after its start.');
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 100) throw new BadRequestException('Add between 1 and 100 sale products.');
    const items: Array<{ productId: string; salePrice: Prisma.Decimal; quantityLimit: number }> = [];
    const seen = new Set<string>();
    for (const raw of body.items) {
      if (!raw || typeof raw !== 'object') throw new BadRequestException('Each sale item must be an object.');
      const item = raw as Record<string, unknown>;
      const productId = this.text(item.productId, 'item.productId', 100);
      if (seen.has(productId)) throw new BadRequestException('A product can only appear once in a flash sale.');
      seen.add(productId);
      const product = await this.eligibleProduct(productId);
      let salePrice: Prisma.Decimal;
      try { salePrice = new Prisma.Decimal(String(item.salePrice)); } catch { throw new BadRequestException(`Sale price for ${product.name} is invalid.`); }
      const quantityLimit = Number(item.quantityLimit);
      if (!salePrice.isFinite() || salePrice.lte(0) || salePrice.gte(product.price)) throw new BadRequestException(`Sale price for ${product.name} must be positive and lower than its current price.`);
      if (!Number.isInteger(quantityLimit) || quantityLimit < 1 || quantityLimit > product.stock) throw new BadRequestException(`Sale quantity for ${product.name} must be between 1 and current stock (${product.stock}).`);
      items.push({ productId, salePrice, quantityLimit });
    }
    return this.prisma.$transaction(async tx => {
      for (const item of items) {
        const overlap = await tx.flashSaleItem.findFirst({
          where: { productId: item.productId, flashSale: { isActive: true, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } },
          select: { id: true },
        });
        if (overlap) throw new ConflictException('A product cannot belong to overlapping active flash-sale campaigns.');
      }
      const sale = await tx.flashSale.create({
        data: { title, description: typeof body.description === 'string' ? body.description.trim().slice(0, 500) : null, startsAt, endsAt, isActive: body.isActive === true, createdById: adminId, items: { create: items } },
        include: { items: true },
      });
      await tx.flashSaleHistory.create({ data: { flashSaleId: sale.id, action: 'CREATED', changedById: adminId, details: { title, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), itemCount: items.length } } });
      return sale;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async updateFlashSale(adminId: string, id: string, body: Record<string, unknown>) {
    const current = await this.prisma.flashSale.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Flash sale not found.');
    const startsAt = body.startsAt === undefined ? current.startsAt : this.date(body.startsAt, 'startsAt')!;
    const endsAt = body.endsAt === undefined ? current.endsAt : this.date(body.endsAt, 'endsAt')!;
    if (endsAt <= startsAt) throw new BadRequestException('Flash sale end must be after its start.');
    const data = {
      ...(body.title !== undefined ? { title: this.text(body.title, 'title') } : {}),
      ...(body.description !== undefined ? { description: typeof body.description === 'string' ? body.description.trim().slice(0, 500) : null } : {}),
      startsAt, endsAt,
      ...(typeof body.isActive === 'boolean' ? { isActive: body.isActive } : {}),
      updatedById: adminId,
    };
    return this.prisma.$transaction(async tx => {
      if (data.isActive === true || (body.isActive === undefined && current.isActive)) {
        const currentItems = await tx.flashSaleItem.findMany({ where: { flashSaleId: id }, select: { productId: true } });
        const overlap = currentItems.length ? await tx.flashSaleItem.findFirst({
          where: {
            productId: { in: currentItems.map(item => item.productId) },
            flashSale: { id: { not: id }, isActive: true, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
          },
          select: { id: true },
        }) : null;
        if (overlap) throw new ConflictException('This campaign overlaps another active flash sale for one or more of its products.');
      }
      const updated = await tx.flashSale.update({ where: { id }, data });
      await tx.flashSaleHistory.create({ data: { flashSaleId: id, action: 'UPDATED', changedById: adminId, details: { title: updated.title, description: updated.description, startsAt: updated.startsAt.toISOString(), endsAt: updated.endsAt.toISOString(), isActive: updated.isActive } } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
