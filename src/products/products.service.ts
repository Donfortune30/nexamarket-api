import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ProductDisplaySection, ProductQuestionStatus, ProductStatus, ReviewStatus, VendorStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProductDto } from './dto/create-product.dto';
import { AdminCreateProductDto } from './dto/admin-create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { notifyBackInStockSubscribers } from './back-in-stock.util';
import { PriceDropAlertsService } from '../price-drop-alerts/price-drop-alerts.service';
import { NexaWebhookDeliveryService } from '../marketplace-plugins/nexa-webhook-delivery.service';

const productRelations = {
  vendor: { select: { id: true, name: true, slug: true } },
  category: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ProductInclude;

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService, private readonly webhooks: NexaWebhookDeliveryService, private readonly priceAlerts?: PriceDropAlertsService) {}

  private pageOptions(query: Record<string, string | undefined>) {
    const pageValue = Number(query.page ?? 1);
    const limitValue = Number(query.limit ?? 20);
    const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
    const limit = Number.isInteger(limitValue) && limitValue > 0 ? Math.min(limitValue, 50) : 20;
    return { page, limit, skip: (page - 1) * limit };
  }

  async getBackInStockStatus(userId: string, productId: string) {
    const product = await this.prisma.product.findFirst({
      where: {
        id: productId,
        status: ProductStatus.ACTIVE,
        OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }],
        vendor: { status: VendorStatus.APPROVED },
      },
      select: { id: true, stock: true },
    });
    if (!product) throw new NotFoundException('Product not found.');
    const subscription = await this.prisma.backInStockSubscription.findUnique({
      where: { userId_productId: { userId, productId } },
      select: { active: true },
    });
    return { subscribed: Boolean(subscription?.active), inStock: product.stock > 0 };
  }

  async subscribeBackInStock(userId: string, productId: string) {
    const customer = await this.prisma.user.findFirst({
      where: { id: userId, role: 'CUSTOMER', isActive: true },
      select: { id: true },
    });
    if (!customer) throw new ForbiddenException('An active customer account is required for restock alerts.');
    const product = await this.prisma.product.findFirst({
      where: {
        id: productId,
        status: ProductStatus.ACTIVE,
        OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }],
        vendor: { status: VendorStatus.APPROVED },
      },
      select: { id: true, stock: true },
    });
    if (!product) throw new NotFoundException('Product not found.');
    if (product.stock > 0) return { subscribed: false, inStock: true, message: 'This product is already available.' };
    await this.prisma.backInStockSubscription.upsert({
      where: { userId_productId: { userId, productId } },
      create: { userId, productId, active: true },
      update: { active: true, notifiedAt: null },
    });
    return { subscribed: true, inStock: false };
  }

  async unsubscribeBackInStock(userId: string, productId: string) {
    await this.prisma.backInStockSubscription.updateMany({
      where: { userId, productId, active: true },
      data: { active: false },
    });
    return { subscribed: false };
  }

  async listPublic(query: Record<string, string | undefined>) {
    const { page, limit, skip } = this.pageOptions(query);
    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.ACTIVE,
      vendor: { status: VendorStatus.APPROVED },
      AND: [{ OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }] }],
    };
    const term = query.q?.trim().slice(0, 100);
    if (term) {
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
        { vendor: { name: { contains: term, mode: 'insensitive' } } },
      ];
    }
    if (query.category) {
      where.category = { slug: query.category };
    }
    if (query.displaySection) {
      if (!Object.values(ProductDisplaySection).includes(query.displaySection as ProductDisplaySection)) {
        throw new BadRequestException('Invalid product display section.');
      }
      where.displaySection = query.displaySection as ProductDisplaySection;
    }

    const minPrice = query.minPrice === undefined ? undefined : Number(query.minPrice);
    const maxPrice = query.maxPrice === undefined ? undefined : Number(query.maxPrice);
    if (query.minPrice !== undefined && (!Number.isFinite(minPrice) || minPrice! < 0)) {
      throw new BadRequestException('Minimum price must be a valid non-negative amount.');
    }
    if (query.maxPrice !== undefined && (!Number.isFinite(maxPrice) || maxPrice! < 0)) {
      throw new BadRequestException('Maximum price must be a valid non-negative amount.');
    }
    if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
      throw new BadRequestException('Minimum price cannot exceed maximum price.');
    }
    if (minPrice !== undefined || maxPrice !== undefined) {
      where.price = {
        ...(minPrice !== undefined ? { gte: minPrice } : {}),
        ...(maxPrice !== undefined ? { lte: maxPrice } : {}),
      };
    }
    if (query.inStockOnly !== undefined && !['true', 'false'].includes(query.inStockOnly)) {
      throw new BadRequestException('Invalid in-stock filter.');
    }
    if (query.inStockOnly === 'true') where.stock = { gt: 0 };

    let orderBy: Prisma.ProductOrderByWithRelationInput = { createdAt: 'desc' };
    if (query.sort === 'price_asc') orderBy = { price: 'asc' };
    if (query.sort === 'price_desc') orderBy = { price: 'desc' };
    if (query.sort && !['newest', 'price_asc', 'price_desc'].includes(query.sort)) {
      throw new BadRequestException('Invalid product sort order.');
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        include: productRelations,
      }),
      this.prisma.product.count({ where }),
    ]);
    if (items.length > 0 || !term || term.length < 3) {
      return { items, page, limit, total, pages: Math.ceil(total / limit), searchMode: 'EXACT' };
    }

    // Typo-tolerant fallback: only runs when the exact database search has no
    // matches. The bounded candidate scan keeps normal catalogue requests fast.
    const fallbackWhere = { ...where };
    delete fallbackWhere.OR;
    const candidates = await this.prisma.product.findMany({
      where: fallbackWhere,
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        id: true,
        name: true,
        description: true,
        vendor: { select: { name: true } },
        category: { select: { name: true } },
      },
    });
    const queryTokens = this.searchTokens(term);
    const ranked = candidates
      .map(candidate => {
        const nameScore = this.searchSimilarity(term, candidate.name);
        const vendorScore = this.searchSimilarity(term, candidate.vendor?.name ?? '');
        const categoryScore = this.searchSimilarity(term, candidate.category?.name ?? '');
        const descriptionScore = Math.min(0.45, this.searchSimilarity(term, candidate.description ?? '') * 0.45);
        const tokenScore = queryTokens.length
          ? queryTokens.reduce((score, token) => score + (this.searchTokens(candidate.name).some(value => value.startsWith(token) || token.startsWith(value)) ? 1 : 0), 0) / queryTokens.length
          : 0;
        return { id: candidate.id, score: Math.max(nameScore, vendorScore * 0.8, categoryScore * 0.7, descriptionScore, tokenScore * 0.65) };
      })
      .filter(candidate => candidate.score >= 0.22)
      .sort((a, b) => b.score - a.score);
    const fuzzyTotal = ranked.length;
    const pageIds = ranked.slice(skip, skip + limit).map(candidate => candidate.id);
    if (!pageIds.length) {
      return { items: [], page, limit, total: 0, pages: 0, searchMode: 'FUZZY_FALLBACK' };
    }
    const fuzzyItems = await this.prisma.product.findMany({
      where: { ...fallbackWhere, id: { in: pageIds } },
      include: productRelations,
    });
    const byId = new Map(fuzzyItems.map(item => [item.id, item]));
    return {
      items: pageIds.flatMap(id => byId.has(id) ? [byId.get(id)] : []),
      page,
      limit,
      total: fuzzyTotal,
      pages: Math.ceil(fuzzyTotal / limit),
      searchMode: 'FUZZY_FALLBACK',
    };
  }

  private searchTokens(value: string): string[] {
    return value.toLowerCase().normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').match(/[a-z0-9]+/g) ?? [];
  }

  private searchSimilarity(left: string, right: string): number {
    const trigrams = (value: string) => {
      const normalized = `  ${value.toLowerCase().normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()}  `;
      const grams = new Set<string>();
      for (let index = 0; index <= normalized.length - 3; index += 1) grams.add(normalized.slice(index, index + 3));
      return grams;
    };
    const a = trigrams(left);
    const b = trigrams(right);
    if (!a.size || !b.size) return 0;
    let intersection = 0;
    for (const gram of a) if (b.has(gram)) intersection += 1;
    return intersection / (a.size + b.size - intersection);
  }

  async getPublicById(id: string) {
    const product = await this.prisma.product.findFirst({
      where: {
        id,
        status: ProductStatus.ACTIVE,
        vendor: { status: VendorStatus.APPROVED },
        OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }],
      },
      include: productRelations,
    });
    if (!product) throw new NotFoundException('Product not found.');
    return product;
  }

  async listCategories() {
    return this.prisma.category.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, slug: true, parentId: true },
    });
  }

  private async approvedVendor(ownerId: string) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { ownerId },
      select: { id: true, status: true },
    });
    if (!vendor) throw new NotFoundException('Vendor account not found.');
    if (vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException('Your seller account must be approved before managing products.');
    }
    return vendor;
  }

  private validateAdminImages(images?: string[]) {
    if (!images) return;
    for (const image of images) {
      try {
        if (new URL(image).protocol !== 'https:') throw new Error();
      } catch {
        throw new BadRequestException('Product image URLs must use HTTPS.');
      }
    }
  }

  private async validateCategory(categoryId?: string) {
    if (!categoryId) return;
    const category = await this.prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (!category) throw new BadRequestException('Selected product category does not exist.');
  }

  async createForVendor(ownerId: string, dto: CreateProductDto) {
    const vendor = await this.approvedVendor(ownerId);
    await this.validateCategory(dto.categoryId);
    this.validateAdminImages(dto.images);
    const publishAt = dto.publishAt ? new Date(dto.publishAt) : null;
    const promotionPrice = dto.promotionPrice ?? null;
    const promotionStartsAt = dto.promotionStartsAt ? new Date(dto.promotionStartsAt) : null;
    const promotionEndsAt = dto.promotionEndsAt ? new Date(dto.promotionEndsAt) : null;
    const status = dto.status === 'DRAFT' ? ProductStatus.DRAFT : ProductStatus.ACTIVE;
    if (status === ProductStatus.ACTIVE && (dto.images?.length ?? 0) < 3) {
      throw new BadRequestException('Add at least 3 product photos before publishing this listing.');
    }
    if (promotionPrice !== null && promotionPrice >= dto.price) throw new BadRequestException('Promotion price must be lower than the regular product price.');
    if ((promotionStartsAt && !promotionPrice) || (promotionEndsAt && !promotionPrice)) throw new BadRequestException('Set a promotion price before configuring its dates.');
    if (promotionStartsAt && promotionEndsAt && promotionEndsAt <= promotionStartsAt) throw new BadRequestException('Promotion end must be after its start.');
    const baseSlug = dto.name
      .trim()
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 70);
    const slug = `${baseSlug || 'product'}-${randomBytes(3).toString('hex')}`;

    const product = await this.prisma.$transaction(async tx => {
      const product = await tx.product.create({
        data: {
          vendorId: vendor.id,
          name: dto.name.trim(),
          slug,
          description: dto.description?.trim() || null,
          categoryId: dto.categoryId || null,
          price: dto.price,
          stock: dto.stock,
          images: dto.images ?? [],
          // Approved sellers control publication; drafts remain optional.
          status,
          displaySection: dto.displaySection ?? ProductDisplaySection.STANDARD,
          publishAt,
          promotionPrice,
          promotionStartsAt,
          promotionEndsAt,
        },
        include: productRelations,
      });
      await tx.productStockAdjustment.create({
        data: {
          productId: product.id,
          vendorId: vendor.id,
          previousStock: 0,
          newStock: dto.stock,
          quantityDelta: dto.stock,
          changedById: ownerId,
          actorRole: 'VENDOR',
          reason: 'Initial stock entered when product was created.',
        },
      });
      return product;
    });
    try {
      await this.webhooks.publishEvent('product.created', {
        productId: product.id, name: product.name, slug: product.slug,
        vendorId: product.vendor.id, vendorName: product.vendor.name,
        price: product.price.toString(), currency: product.currency, stock: product.stock,
        status: product.status, createdAt: product.createdAt.toISOString(),
      });
    } catch { /* Product creation is committed independently of webhook availability. */ }
    return product;
  }

  async listForVendor(ownerId: string, query: Record<string, string | undefined>) {
    const vendor = await this.approvedVendor(ownerId);
    const { page, limit, skip } = this.pageOptions(query);
    const where: Prisma.ProductWhereInput = { vendorId: vendor.id };
    if (query.status) {
      if (!Object.values(ProductStatus).includes(query.status as ProductStatus)) {
        throw new BadRequestException('Invalid product status.');
      }
      where.status = query.status as ProductStatus;
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip,
        take: limit,
        include: {
          category: { select: { id: true, name: true, slug: true } },
          stockAdjustments: { orderBy: { createdAt: 'desc' }, take: 10 },
        },
      }),
      this.prisma.product.count({ where }),
    ]);
    return { items, page, limit, total, pages: Math.ceil(total / limit) };
  }

  async updateForVendor(ownerId: string, productId: string, dto: UpdateProductDto) {
    const vendor = await this.approvedVendor(ownerId);
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, vendorId: vendor.id },
      select: { id: true, name: true, status: true, stock: true, price: true, promotionPrice: true, promotionStartsAt: true, promotionEndsAt: true, images: true },
    });
    if (!existing) throw new NotFoundException('Product not found in your store.');
    await this.validateCategory(dto.categoryId);
    this.validateAdminImages(dto.images);
    const nextPrice = dto.price ?? Number(existing.price);
    const nextPromotionPrice = dto.promotionPrice !== undefined ? dto.promotionPrice : existing.promotionPrice;
    const nextPromotionStartsAt = dto.promotionStartsAt !== undefined ? (dto.promotionStartsAt ? new Date(dto.promotionStartsAt) : null) : existing.promotionStartsAt;
    const nextPromotionEndsAt = dto.promotionEndsAt !== undefined ? (dto.promotionEndsAt ? new Date(dto.promotionEndsAt) : null) : existing.promotionEndsAt;
    if (nextPromotionPrice !== null && Number(nextPromotionPrice) >= nextPrice) throw new BadRequestException('Promotion price must be lower than the regular product price.');
    if ((nextPromotionStartsAt || nextPromotionEndsAt) && nextPromotionPrice === null) throw new BadRequestException('A promotion price is required when promotion dates are set.');
    if (nextPromotionStartsAt && nextPromotionEndsAt && nextPromotionEndsAt <= nextPromotionStartsAt) throw new BadRequestException('Promotion end must be after its start.');
    if (dto.status === 'ACTIVE' && existing.status === ProductStatus.ARCHIVED) {
      throw new ForbiddenException('A listing removed by marketplace administration cannot be republished by the seller. Contact marketplace support.');
    }
    const nextStatus = dto.status === 'DRAFT' ? ProductStatus.DRAFT
      : dto.status === 'ACTIVE' ? ProductStatus.ACTIVE : existing.status;
    const nextImages = dto.images !== undefined ? dto.images : existing.images;
    if (nextStatus === ProductStatus.ACTIVE && nextImages.length < 3) {
      throw new BadRequestException('Add at least 3 product photos before publishing this listing.');
    }
    const product = await this.prisma.$transaction(async tx => {
      const changed = await tx.product.updateMany({
        where: { id: productId, vendorId: vendor.id, status: existing.status },
        data: {
          ...(dto.name != null ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId || null } : {}),
          ...(dto.price != null ? { price: dto.price } : {}),
          ...(dto.stock != null ? { stock: dto.stock } : {}),
          ...(dto.images !== undefined ? { images: dto.images ?? [] } : {}),
          ...(dto.displaySection !== undefined ? { displaySection: dto.displaySection } : {}),
          ...(dto.publishAt !== undefined ? { publishAt: dto.publishAt ? new Date(dto.publishAt) : null } : {}),
          ...(dto.promotionPrice !== undefined || dto.price !== undefined ? { promotionPrice: nextPromotionPrice } : {}),
          ...(dto.promotionStartsAt !== undefined || dto.promotionPrice === null ? { promotionStartsAt: dto.promotionPrice === null ? null : nextPromotionStartsAt } : {}),
          ...(dto.promotionEndsAt !== undefined || dto.promotionPrice === null ? { promotionEndsAt: dto.promotionPrice === null ? null : nextPromotionEndsAt } : {}),
          ...(dto.promotionPrice !== undefined || dto.promotionStartsAt !== undefined || dto.promotionEndsAt !== undefined ? { promotionNotifiedAt: null } : {}),
          status: nextStatus,
        },
      });
      if (changed.count !== 1) throw new ConflictException('This product changed while you were editing it. Refresh and try again.');
      if (existing.price != null && (dto.price != null || dto.promotionPrice !== undefined || dto.promotionStartsAt !== undefined || dto.promotionEndsAt !== undefined)) {
      const now = new Date();
      const previousPromoActive = existing.promotionPrice != null && (!existing.promotionStartsAt || existing.promotionStartsAt <= now) && (!existing.promotionEndsAt || existing.promotionEndsAt > now);
      const nextPromoActive = nextPromotionPrice != null && (!nextPromotionStartsAt || nextPromotionStartsAt <= now) && (!nextPromotionEndsAt || nextPromotionEndsAt > now);
      const previousEffectivePrice = previousPromoActive ? existing.promotionPrice! : existing.price;
      const nextEffectivePrice = nextPromoActive ? new Prisma.Decimal(nextPromotionPrice!) : new Prisma.Decimal(nextPrice);
      if (existing.status === ProductStatus.ACTIVE) await this.priceAlerts?.notifyPriceDropSubscribers(tx, productId, existing.name, previousEffectivePrice, nextEffectivePrice);
      }
      if (dto.stock != null && dto.stock !== existing.stock) {
        await tx.productStockAdjustment.create({ data: {
          productId, vendorId: vendor.id, previousStock: existing.stock, newStock: dto.stock,
          quantityDelta: dto.stock - existing.stock, changedById: ownerId, actorRole: 'VENDOR',
          reason: 'Seller product edit.',
        }});
      }
      if ((dto.stock != null && existing.stock <= 0 && dto.stock > 0) || (existing.status !== ProductStatus.ACTIVE && nextStatus === ProductStatus.ACTIVE && (dto.stock ?? existing.stock) > 0)) {
        await notifyBackInStockSubscribers(tx, productId);
      }
      if (existing.status !== nextStatus) {
        await tx.productModerationHistory.create({ data: {
          productId, fromStatus: existing.status, toStatus: nextStatus,
          note: nextStatus === ProductStatus.ACTIVE ? 'Published by product owner.' : 'Unpublished by product owner.',
          changedById: ownerId,
        }});
      }
      return tx.product.findUniqueOrThrow({ where: { id: productId }, include: productRelations });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    try {
      await this.webhooks.publishEvent('product.updated', {
        productId: product.id, name: product.name, slug: product.slug,
        vendorId: product.vendor.id, vendorName: product.vendor.name,
        price: product.price.toString(), currency: product.currency, stock: product.stock,
        status: product.status, updatedAt: product.updatedAt.toISOString(),
      });
    } catch { /* Product updates must not fail after the database commit. */ }
    return product;
  }

  async updateStock(ownerId: string, productId: string, stock: number, reason?: string) {
    const vendor = await this.approvedVendor(ownerId);
    const cleanReason = reason?.trim();
    if (reason !== undefined && (!cleanReason || cleanReason.length < 3)) {
      throw new BadRequestException('Stock adjustment reason must contain at least 3 characters.');
    }
    return this.prisma.$transaction(async tx => {
      const existing = await tx.product.findFirst({
        where: { id: productId, vendorId: vendor.id },
        select: { id: true, name: true, stock: true },
      });
      if (!existing) throw new NotFoundException('Product not found in your store.');
      const changed = await tx.product.updateMany({
        where: { id: productId, vendorId: vendor.id, stock: existing.stock },
        data: { stock },
      });
      if (changed.count !== 1) throw new ConflictException('Stock changed in another session. Refresh and try again.');
      if (stock !== existing.stock) {
        await tx.productStockAdjustment.create({
          data: {
            productId,
            vendorId: vendor.id,
            previousStock: existing.stock,
            newStock: stock,
            quantityDelta: stock - existing.stock,
            changedById: ownerId,
            actorRole: 'VENDOR',
            reason: cleanReason || 'Seller stock adjustment.',
          },
        });
        if (existing.stock > 5 && stock <= 5) {
          await tx.notification.create({
            data: {
              userId: ownerId,
              type: 'LOW_STOCK',
              title: stock === 0 ? 'Product is out of stock' : 'Product stock is running low',
              message: `${existing.name} has ${stock} unit(s) remaining. Replenish your inventory to avoid missed orders.`,
              href: '/vendor/products',
            },
          });
        }
        if (existing.stock <= 0 && stock > 0) await notifyBackInStockSubscribers(tx, productId);
      }
      return tx.product.findUniqueOrThrow({
        where: { id: productId },
        select: { id: true, name: true, stock: true, updatedAt: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async archiveForVendor(ownerId: string, productId: string) {
    const vendor = await this.approvedVendor(ownerId);
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, vendorId: vendor.id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Product not found in your store.');
    const product = await this.prisma.product.update({
      where: { id: productId },
      data: { status: ProductStatus.ARCHIVED },
      select: { id: true, name: true, status: true, updatedAt: true },
    });
    try { await this.webhooks.publishEvent('product.status_changed', { productId: product.id, name: product.name, status: product.status, changedAt: product.updatedAt.toISOString() }); }
    catch { /* Preserve the committed product archive if webhook queuing is unavailable. */ }
    return product;
  }

  async listPublicReviews(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: ProductStatus.ACTIVE, OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }], vendor: { status: VendorStatus.APPROVED } },
      select: { id: true },
    });
    if (!product) throw new NotFoundException('Product not found.');
    const [items, summary] = await this.prisma.$transaction([
      this.prisma.productReview.findMany({
        where: { productId, status: ReviewStatus.APPROVED, verifiedPurchase: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true, rating: true, title: true, comment: true, verifiedPurchase: true, createdAt: true,
          user: { select: { firstName: true } },
        },
      }),
      this.prisma.productReview.aggregate({
        where: { productId, status: ReviewStatus.APPROVED, verifiedPurchase: true },
        _avg: { rating: true },
        _count: { _all: true },
      }),
    ]);
    return {
      items,
      total: summary._count._all,
      averageRating: summary._avg.rating ? Number(summary._avg.rating.toFixed(2)) : 0,
      limit: 50,
    };
  }

  async saveReview(userId: string, productId: string, dto: { rating: number; title?: string; comment?: string }) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: ProductStatus.ACTIVE, OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }], vendor: { status: VendorStatus.APPROVED } },
      select: { id: true, vendor: { select: { ownerId: true } } },
    });
    if (!product) throw new NotFoundException('Product not found.');
    const user = await this.prisma.user.findFirst({
      where: { id: userId, isActive: true, role: 'CUSTOMER' },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('Active customer account was not found.');
    if (product.vendor.ownerId === userId) {
      throw new ForbiddenException('Sellers cannot review their own products.');
    }

    // A review is eligible only after this customer has received this exact product.
    // Successful online payments and delivered cash-on-delivery orders are both valid.
    const purchase = await this.prisma.orderItem.findFirst({
      where: {
        productId,
        order: {
          customerId: userId,
          status: { notIn: ['CANCELLED', 'REFUNDED'] },
          payment: {
            is: {
              OR: [
                { status: 'SUCCESS' },
                { provider: 'CASH_ON_DELIVERY', status: 'PENDING' },
              ],
            },
          },
        },
        OR: [
          { vendorOrder: { status: 'DELIVERED' } },
          { vendorOrderId: null, order: { status: 'DELIVERED' } },
        ],
      },
      select: { id: true },
    });
    if (!purchase) {
      throw new ForbiddenException('You can review this product after your order has been delivered.');
    }

    return this.prisma.productReview.upsert({
      where: { productId_userId: { productId, userId } },
      create: {
        productId, userId, rating: dto.rating,
        title: dto.title?.trim() || null,
        comment: dto.comment?.trim() || null,
        verifiedPurchase: true,
      },
      update: {
        rating: dto.rating,
        title: dto.title?.trim() || null,
        comment: dto.comment?.trim() || null,
        verifiedPurchase: true,
      },
      select: {
        id: true, productId: true, rating: true, title: true, comment: true,
        verifiedPurchase: true, createdAt: true, updatedAt: true,
      },
    });
  }

  async createForAdmin(adminId: string, dto: AdminCreateProductDto) {
    const vendor = await this.prisma.vendor.findUnique({ where: { id: dto.vendorId }, select: { id: true, status: true, ownerId: true } });
    if (!vendor) throw new NotFoundException('Selected seller account was not found.');
    if (vendor.status !== VendorStatus.APPROVED) throw new ForbiddenException('Products can only be created for approved sellers.');
    await this.validateCategory(dto.categoryId);
    const baseSlug = dto.name.trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
    const slug = `${baseSlug || 'product'}-${randomBytes(3).toString('hex')}`;
    const status = dto.status === 'ACTIVE' ? ProductStatus.ACTIVE : ProductStatus.DRAFT;
    return this.prisma.$transaction(async tx => {
      const created = await tx.product.create({ data: { vendorId: vendor.id, name: dto.name.trim(), slug, description: dto.description?.trim() || null, categoryId: dto.categoryId || null, price: dto.price, stock: dto.stock, images: dto.images ?? [], status }, select: { id: true } });
      if (dto.stock > 0) {
        await tx.productStockAdjustment.create({ data: {
          productId: created.id, vendorId: vendor.id, previousStock: 0, newStock: dto.stock,
          quantityDelta: dto.stock, changedById: adminId, actorRole: 'ADMIN',
          reason: 'Initial stock entered when product was created by administrator.',
        }});
      }
      if (status === ProductStatus.ACTIVE) await tx.productModerationHistory.create({ data: { productId: created.id, fromStatus: ProductStatus.DRAFT, toStatus: ProductStatus.ACTIVE, note: 'Product published at creation by administrator', changedById: adminId } });
      return tx.product.findUniqueOrThrow({ where: { id: created.id }, include: productRelations });
    });
  }

  async updateForAdmin(adminId: string, productId: string, dto: UpdateProductDto) {
    const existing = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, name: true, status: true, vendorId: true, stock: true, price: true, promotionPrice: true, promotionStartsAt: true, promotionEndsAt: true, vendor: { select: { status: true } } },
    });
    if (!existing) throw new NotFoundException('Product listing not found.');
    if (dto.status !== undefined) throw new BadRequestException('Use the product moderation controls to change listing status.');
    await this.validateCategory(dto.categoryId);
    this.validateAdminImages(dto.images);
    return this.prisma.$transaction(async tx => {
      const changed = await tx.product.updateMany({
        where: { id: productId, ...(dto.stock != null ? { stock: existing.stock } : {}) },
        data: {
          ...(dto.name != null ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId || null } : {}),
          ...(dto.price != null ? { price: dto.price } : {}),
          ...(dto.stock != null ? { stock: dto.stock } : {}),
          ...(dto.images !== undefined ? { images: dto.images ?? [] } : {}),
        },
      });
      if (changed.count !== 1) throw new ConflictException('This product changed while you were editing it. Refresh and try again.');
      if (existing.price != null && dto.price != null) {
      const now = new Date();
      const previousPromoActive = existing.promotionPrice != null && (!existing.promotionStartsAt || existing.promotionStartsAt <= now) && (!existing.promotionEndsAt || existing.promotionEndsAt > now);
      const previousEffectivePrice = previousPromoActive ? existing.promotionPrice! : existing.price;
      const nextEffectivePrice = previousPromoActive ? existing.promotionPrice! : new Prisma.Decimal(dto.price ?? Number(existing.price));
      if (existing.status === ProductStatus.ACTIVE && existing.vendor?.status === VendorStatus.APPROVED) {
        await this.priceAlerts?.notifyPriceDropSubscribers(tx, productId, existing.name, previousEffectivePrice, nextEffectivePrice);
      }
      }
      if (dto.stock != null && dto.stock !== existing.stock) {
        await tx.productStockAdjustment.create({ data: {
          productId, vendorId: existing.vendorId, previousStock: existing.stock, newStock: dto.stock,
          quantityDelta: dto.stock - existing.stock, changedById: adminId, actorRole: 'ADMIN',
          reason: 'Administrator product stock adjustment.',
        }});
        if (existing.stock <= 0 && dto.stock > 0) await notifyBackInStockSubscribers(tx, productId);
      }
      return tx.product.findUniqueOrThrow({ where: { id: productId }, include: productRelations });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async listAdminModeration(query: Record<string, string | undefined>) {
    const pageValue = Number(query.page ?? 1);
    const limitValue = Number(query.limit ?? 25);
    const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
    const limit = Number.isInteger(limitValue) && limitValue > 0 ? Math.min(limitValue, 50) : 25;
    const where: Prisma.ProductWhereInput = {};
    if (query.status && query.status !== 'ALL') {
      if (!Object.values(ProductStatus).includes(query.status as ProductStatus)) {
        throw new BadRequestException('Invalid product status.');
      }
      where.status = query.status as ProductStatus;
    }
    const term = query.q?.trim().slice(0, 100);
    if (term) {
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
        { vendor: { name: { contains: term, mode: 'insensitive' } } },
        { vendor: { owner: { email: { contains: term, mode: 'insensitive' } } } },
      ];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        include: {
          vendor: { select: { id: true, name: true, slug: true, status: true, contactEmail: true, owner: { select: { email: true } } } },
          category: { select: { id: true, name: true, slug: true } },
          moderationHistory: { orderBy: { createdAt: 'desc' }, take: 10, select: {
            id: true, fromStatus: true, toStatus: true, note: true, changedById: true, createdAt: true,
          } },
        },
      }),
      this.prisma.product.count({ where }),
    ]);
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async moderateProduct(adminId: string, productId: string, dto: { status: 'ACTIVE' | 'ARCHIVED'; note?: string }) {
    const current = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, name: true, status: true, stock: true, vendorId: true, images: true, vendor: { select: { status: true, ownerId: true } } },
    });
    if (!current) throw new NotFoundException('Product listing not found.');
    const nextStatus = dto.status as ProductStatus;
    if (current.status === nextStatus) throw new ConflictException('This product already has the requested status.');
    if (nextStatus === ProductStatus.ACTIVE && current.vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException('A listing cannot be published while its seller account is not approved.');
    }
    if (nextStatus === ProductStatus.ACTIVE && current.images.length < 3) {
      throw new BadRequestException('Add at least 3 product photos before publishing this listing.');
    }
    const note = dto.note?.trim() || null;
    try {
      const product = await this.prisma.$transaction(async tx => {
        const changed = await tx.product.updateMany({
          where: { id: productId, status: current.status },
          data: { status: nextStatus },
        });
        if (changed.count !== 1) throw new ConflictException('This listing changed while you were working. Refresh and try again.');
        if (nextStatus === ProductStatus.ACTIVE && current.stock > 0) {
          await notifyBackInStockSubscribers(tx, productId);
        }
        await tx.productModerationHistory.create({ data: {
          productId, fromStatus: current.status, toStatus: nextStatus, note, changedById: adminId,
        }});
        await tx.notification.create({ data: {
          userId: current.vendor.ownerId,
          type: nextStatus === ProductStatus.ARCHIVED ? 'PRODUCT_MODERATED_ARCHIVED' : 'PRODUCT_MODERATED_RESTORED',
          title: nextStatus === ProductStatus.ARCHIVED ? 'Product listing removed from marketplace' : 'Product listing restored',
          message: nextStatus === ProductStatus.ARCHIVED
            ? 'Your product "' + current.name + '" has been removed from public marketplace view by an administrator. ' + (note || 'Contact marketplace support if you need clarification.')
            : 'Your product "' + current.name + '" has been restored to public marketplace view.',
          href: '/vendor/products',
        }});
        return tx.product.findUniqueOrThrow({
          where: { id: productId },
          include: {
            vendor: { select: { id: true, name: true, status: true } },
            category: { select: { id: true, name: true, slug: true } },
            moderationHistory: { orderBy: { createdAt: 'desc' }, take: 10 },
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      try {
        await this.webhooks.publishEvent('product.status_changed', {
          productId: product.id, name: product.name, status: product.status,
          vendorId: product.vendor.id, vendorName: product.vendor.name,
          changedAt: new Date().toISOString(),
        });
      } catch { /* Keep moderation committed even if the webhook queue is unavailable. */ }
      return { message: nextStatus === ProductStatus.ARCHIVED ? 'Product listing archived from public view.' : 'Product listing restored to public view.', product };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('The listing is being updated. Refresh and try again.');
      }
      throw error;
    }
  }


  async listAdminReviews(query: Record<string, string | undefined>) {
    const pageValue = Number(query.page ?? 1);
    const limitValue = Number(query.limit ?? 25);
    const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
    const limit = Number.isInteger(limitValue) && limitValue > 0 ? Math.min(limitValue, 50) : 25;
    const status = query.status && query.status !== 'ALL' ? query.status : undefined;
    if (status && !Object.values(ReviewStatus).includes(status as ReviewStatus)) {
      throw new BadRequestException('Invalid review moderation status.');
    }
    const term = query.q?.trim().slice(0, 100);
    const where: Prisma.ProductReviewWhereInput = {
      ...(status ? { status: status as ReviewStatus } : {}),
      ...(term ? { OR: [
        { title: { contains: term, mode: 'insensitive' } },
        { comment: { contains: term, mode: 'insensitive' } },
        { product: { name: { contains: term, mode: 'insensitive' } } },
        { user: { email: { contains: term, mode: 'insensitive' } } },
        { user: { firstName: { contains: term, mode: 'insensitive' } } },
      ] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.productReview.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        include: {
          product: { select: { id: true, name: true, slug: true } },
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
          moderationHistory: { orderBy: { createdAt: 'desc' }, take: 10 },
        },
      }),
      this.prisma.productReview.count({ where }),
    ]);
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async moderateReview(adminId: string, reviewId: string, dto: { status: 'APPROVED' | 'HIDDEN'; note?: string }) {
    const current = await this.prisma.productReview.findUnique({
      where: { id: reviewId },
      select: { id: true, status: true, userId: true, product: { select: { name: true } } },
    });
    if (!current) throw new NotFoundException('Product review not found.');
    const nextStatus = dto.status as ReviewStatus;
    if (current.status === nextStatus) throw new ConflictException('This review already has the requested status.');
    const note = dto.note?.trim() || null;
    const review = await this.prisma.$transaction(async tx => {
      const changed = await tx.productReview.updateMany({
        where: { id: reviewId, status: current.status },
        data: { status: nextStatus },
      });
      if (changed.count !== 1) throw new ConflictException('This review changed while you were working. Refresh and try again.');
      await tx.productReviewModerationHistory.create({
        data: { reviewId, fromStatus: current.status, toStatus: nextStatus, note, changedById: adminId },
      });
      await tx.notification.create({
        data: {
          userId: current.userId,
          type: nextStatus === ReviewStatus.HIDDEN ? 'REVIEW_HIDDEN' : 'REVIEW_RESTORED',
          title: nextStatus === ReviewStatus.HIDDEN ? 'Your product review was hidden' : 'Your product review was restored',
          message: nextStatus === ReviewStatus.HIDDEN
            ? 'Your review for "' + current.product.name + '" is no longer public. ' + (note || 'Contact support if you need clarification.')
            : 'Your review for "' + current.product.name + '" is visible to shoppers again.',
        },
      });
      return tx.productReview.findUniqueOrThrow({
        where: { id: reviewId },
        include: { product: { select: { id: true, name: true } }, moderationHistory: { orderBy: { createdAt: 'desc' }, take: 10 } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { message: nextStatus === ReviewStatus.HIDDEN ? 'Review hidden from public view.' : 'Review restored to public view.', review };
  }


  private validateQuestionContent(value: string) {
    if (value.length > 2000) throw new BadRequestException('Questions and answers must be 2,000 characters or fewer.');
    const privateContact = /(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:https?:\/\/|www\.)\S+|(?:\+?\d[\d\s().-]{7,}\d))/i;
    if (privateContact.test(value)) throw new BadRequestException('Do not include phone numbers, email addresses, or external links. Keep product questions on NexaMarket.');
  }

  async listPublicQuestions(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: ProductStatus.ACTIVE, vendor: { status: VendorStatus.APPROVED }, OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }] },
      select: { id: true },
    });
    if (!product) throw new NotFoundException('Product not found.');
    const items = await this.prisma.productQuestion.findMany({
      where: { productId, status: ProductQuestionStatus.ANSWERED, answer: { not: null } },
      orderBy: { answeredAt: 'desc' }, take: 40,
      select: { id: true, question: true, answer: true, createdAt: true, answeredAt: true, customer: { select: { firstName: true } }, vendor: { select: { name: true } } },
    });
    return { items, total: items.length };
  }

  async createProductQuestion(customerId: string, productId: string, questionValue: string) {
    const question = questionValue.trim();
    if (!question) throw new BadRequestException('A product question is required.');
    this.validateQuestionContent(question);
    const [product, customer] = await Promise.all([
      this.prisma.product.findFirst({
        where: { id: productId, status: ProductStatus.ACTIVE, vendor: { status: VendorStatus.APPROVED }, OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }] },
        select: { id: true, vendorId: true, name: true, vendor: { select: { ownerId: true } } },
      }),
      this.prisma.user.findFirst({ where: { id: customerId, role: 'CUSTOMER', isActive: true }, select: { id: true } }),
    ]);
    if (!product) throw new NotFoundException('Product not found.');
    if (!customer) throw new ForbiddenException('An active customer account is required to ask a product question.');
    if (product.vendor.ownerId === customerId) throw new ForbiddenException('Sellers cannot ask questions on their own products.');
    const recent = await this.prisma.productQuestion.count({ where: { customerId, productId, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } });
    if (recent >= 5) throw new ConflictException('You have reached the question limit for this product. Try again later.');
    const item = await this.prisma.productQuestion.create({
      data: { productId, customerId, vendorId: product.vendorId, question },
      select: { id: true, question: true, status: true, createdAt: true, product: { select: { id: true, name: true } }, vendor: { select: { name: true } } },
    });
    await this.prisma.notification.create({ data: {
      userId: product.vendor.ownerId, type: 'PRODUCT_QUESTION', title: 'A shopper asked about your product',
      message: 'A shopper has a new question about "' + product.name + '". Reply from your seller workspace.',
      href: '/vendor/questions',
    }});
    return { message: 'Your question has been sent to the seller.', item };
  }

  async listVendorQuestions(ownerId: string, query: Record<string, string | undefined>) {
    const vendor = await this.approvedVendor(ownerId);
    const status = query.status && query.status !== 'ALL' ? query.status : undefined;
    if (status && !Object.values(ProductQuestionStatus).includes(status as ProductQuestionStatus)) throw new BadRequestException('Invalid question status.');
    const pageValue = Number(query.page ?? 1);
    const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
    const limit = 25;
    const where: Prisma.ProductQuestionWhereInput = { vendorId: vendor.id, ...(status ? { status: status as ProductQuestionStatus } : {}) };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.productQuestion.findMany({
        where, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        include: { product: { select: { id: true, name: true, images: true } }, customer: { select: { id: true, firstName: true, lastName: true } } },
      }),
      this.prisma.productQuestion.count({ where }),
    ]);
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async answerProductQuestion(ownerId: string, questionId: string, answerValue: string) {
    const answer = answerValue.trim();
    if (!answer) throw new BadRequestException('An answer is required.');
    this.validateQuestionContent(answer);
    const vendor = await this.approvedVendor(ownerId);
    const current = await this.prisma.productQuestion.findFirst({
      where: { id: questionId, vendorId: vendor.id },
      select: { id: true, status: true, customerId: true, product: { select: { name: true } } },
    });
    if (!current) throw new NotFoundException('Product question not found.');
    if (current.status === ProductQuestionStatus.HIDDEN) throw new ConflictException('This question is hidden by marketplace moderation.');
    if (current.status === ProductQuestionStatus.ANSWERED) throw new ConflictException('This question has already been answered.');
    const changed = await this.prisma.productQuestion.updateMany({
      where: { id: questionId, vendorId: vendor.id, status: ProductQuestionStatus.OPEN },
      data: { answer, status: ProductQuestionStatus.ANSWERED, answeredById: ownerId, answeredAt: new Date(), moderatedAt: null, moderatedById: null, moderationNote: null },
    });
    if (changed.count !== 1) throw new ConflictException('This question changed while you were replying. Refresh and try again.');
    const item = await this.prisma.productQuestion.findUniqueOrThrow({
      where: { id: questionId }, include: { product: { select: { id: true, name: true } }, vendor: { select: { name: true } }, customer: { select: { firstName: true } } },
    });
    await this.prisma.notification.create({ data: {
      userId: current.customerId, type: 'PRODUCT_QUESTION_ANSWER', title: 'A seller answered your product question',
      message: 'The seller has answered your question about "' + current.product.name + '".',
      href: '/products/' + item.product.id,
    }});
    return { message: 'Your answer is now visible on the product page.', item };
  }

  async listAdminQuestions(query: Record<string, string | undefined>) {
    const status = query.status && query.status !== 'ALL' ? query.status : undefined;
    if (status && !Object.values(ProductQuestionStatus).includes(status as ProductQuestionStatus)) throw new BadRequestException('Invalid question status.');
    const pageValue = Number(query.page ?? 1);
    const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
    const limit = 25;
    const term = query.q?.trim().slice(0, 100);
    const where: Prisma.ProductQuestionWhereInput = {
      ...(status ? { status: status as ProductQuestionStatus } : {}),
      ...(term ? { OR: [{ question: { contains: term, mode: 'insensitive' } }, { answer: { contains: term, mode: 'insensitive' } }, { product: { name: { contains: term, mode: 'insensitive' } } }] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.productQuestion.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        include: { product: { select: { id: true, name: true } }, vendor: { select: { id: true, name: true } }, customer: { select: { id: true, firstName: true, lastName: true, email: true } } },
      }),
      this.prisma.productQuestion.count({ where }),
    ]);
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async moderateProductQuestion(adminId: string, questionId: string, dto: { status: 'ANSWERED' | 'HIDDEN'; note?: string }) {
    const current = await this.prisma.productQuestion.findUnique({
      where: { id: questionId }, select: { id: true, status: true, customerId: true, answer: true, product: { select: { id: true, name: true } } },
    });
    if (!current) throw new NotFoundException('Product question not found.');
    if (dto.status === 'ANSWERED' && !current.answer) throw new BadRequestException('A question must have a seller answer before it can be made public.');
    if (current.status === dto.status) throw new ConflictException('This question already has the requested status.');
    const item = await this.prisma.productQuestion.update({
      where: { id: questionId },
      data: { status: dto.status as ProductQuestionStatus, moderatedAt: new Date(), moderatedById: adminId, moderationNote: dto.note?.trim() || null },
      include: { product: { select: { id: true, name: true } }, vendor: { select: { name: true } }, customer: { select: { firstName: true, lastName: true } } },
    });
    await this.prisma.notification.create({ data: {
      userId: current.customerId, type: dto.status === 'HIDDEN' ? 'PRODUCT_QUESTION_HIDDEN' : 'PRODUCT_QUESTION_RESTORED',
      title: dto.status === 'HIDDEN' ? 'Your product question was hidden' : 'Your product question is public',
      message: dto.status === 'HIDDEN' ? 'Your question about "' + current.product.name + '" is no longer public. ' + (dto.note?.trim() || 'Contact marketplace support if you need clarification.') : 'Your question about "' + current.product.name + '" and the seller answer are visible on the product page.',
      href: '/products/' + current.product.id,
    }});
    return { message: dto.status === 'HIDDEN' ? 'Product question hidden from public view.' : 'Product question restored to public view.', item };
  }

}
