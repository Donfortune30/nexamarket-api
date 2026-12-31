import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { BusinessVerificationStatus, MarketplaceAgreementType, OrderStatus, PaymentStatus, Prisma, ProductDisplaySection, ProductStatus, UserRole, VendorOrderStatus, VendorStatus, VendorLedgerEntryType } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ApplyVendorDto } from './dto/apply-vendor.dto';
import { ReviewVendorDto } from './dto/review-vendor.dto';
import { ManageVendorStatusDto } from './dto/manage-vendor-status.dto';
import { UpdateVendorProfileDto } from './dto/update-vendor-profile.dto';
import { ResubmitVendorApplicationDto } from './dto/resubmit-vendor-application.dto';
import { SubmitBusinessVerificationDto } from './dto/submit-business-verification.dto';
import { ReviewBusinessVerificationDto } from './dto/review-business-verification.dto';
import { BusinessVerificationStorageService } from './business-verification-storage.service';
import { NexaWebhookDeliveryService } from '../marketplace-plugins/nexa-webhook-delivery.service';

const vendorOwnerSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class VendorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly webhooks: NexaWebhookDeliveryService,
    @Optional() private readonly businessStorage?: BusinessVerificationStorageService,
  ) {}

  async apply(userId: string, dto: ApplyVendorDto) {
    const existing = await this.prisma.vendor.findUnique({ where: { ownerId: userId } });
    if (existing) {
      throw new ConflictException('A vendor application already exists for this account.');
    }

    const baseSlug = dto.storeName
      .trim()
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 70);
    const slug = `${baseSlug || 'store'}-${randomBytes(3).toString('hex')}`;

    try {
      const vendor = await this.prisma.$transaction(async tx => {
        const created = await tx.vendor.create({
        data: {
          ownerId: userId,
          name: dto.storeName.trim(),
          slug,
          description: dto.description?.trim() || null,
          businessType: dto.businessType.trim(),
          businessAddress: dto.businessAddress.trim(),
          contactPhone: dto.contactPhone.trim(),
          contactEmail: dto.contactEmail.trim().toLowerCase(),
          termsAcceptedAt: new Date(),
          termsVersion: 'v1',
          status: VendorStatus.PENDING,
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: VendorStatus.PENDING,
              note: 'Vendor application submitted',
              changedById: userId,
            },
          },
        },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          createdAt: true,
        },
      });
        await tx.marketplaceAgreementAcceptance.create({
          data: { userId, agreementType: MarketplaceAgreementType.VENDOR_AGREEMENT, version: 'v1' },
        });
        return created;
      });
      return {
        message: 'Your vendor application has been submitted for review.',
        vendor,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A store with these details already exists. Please try again.');
      }
      throw error;
    }
  }

  async resubmitRejectedApplication(userId: string, dto: ResubmitVendorApplicationDto) {
    const current = await this.prisma.vendor.findUnique({
      where: { ownerId: userId },
      select: { id: true, status: true, name: true },
    });
    if (!current) throw new NotFoundException('No vendor application was found for this account.');
    if (current.status !== VendorStatus.REJECTED) {
      throw new ConflictException('Only rejected applications can be corrected and resubmitted.');
    }

    const updated = await this.prisma.$transaction(async tx => {
      const changed = await tx.vendor.updateMany({
        where: { id: current.id, ownerId: userId, status: VendorStatus.REJECTED },
        data: {
          name: dto.storeName.trim(),
          description: dto.description?.trim() || null,
          businessType: dto.businessType.trim(),
          businessAddress: dto.businessAddress.trim(),
          contactPhone: dto.contactPhone.trim(),
          contactEmail: dto.contactEmail.trim().toLowerCase(),
          status: VendorStatus.PENDING,
          reviewNote: null,
          reviewedAt: null,
          reviewedById: null,
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('This application has changed. Refresh and try again.');
      }
      await tx.vendorStatusHistory.create({
        data: {
          vendorId: current.id,
          fromStatus: VendorStatus.REJECTED,
          toStatus: VendorStatus.PENDING,
          note: 'Applicant corrected and resubmitted the application',
          changedById: userId,
        },
      });
      await tx.notification.create({
        data: {
          userId,
          type: 'VENDOR_APPLICATION_RESUBMITTED',
          title: 'Application resubmitted',
          message: 'Your corrected seller application has been submitted for review.',
          href: '/vendor',
        },
      });
      return tx.vendor.findUniqueOrThrow({
        where: { id: current.id },
        select: {
          id: true, name: true, slug: true, status: true, reviewNote: true,
          reviewedAt: true, createdAt: true, updatedAt: true,
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return { message: 'Your corrected vendor application has been resubmitted for review.', vendor: updated };
  }

  async getDashboard(userId: string) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { ownerId: userId },
      select: { id: true, status: true },
    });
    if (!vendor) throw new NotFoundException('Vendor account not found.');
    if (vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException('Your seller account must be approved to view operations metrics.');
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const currentPeriodStart = new Date(today);
    currentPeriodStart.setDate(currentPeriodStart.getDate() - 29);
    const previousPeriodStart = new Date(currentPeriodStart);
    previousPeriodStart.setDate(previousPeriodStart.getDate() - 30);

    const performanceWindowStart = new Date(today);
    performanceWindowStart.setDate(performanceWindowStart.getDate() - 89);
    const [productCount, activeProductCount, lowStockProductCount, outOfStockProductCount, orderStatuses, paidSales, trendOrders, productSalesGroups] = await Promise.all([
      this.prisma.product.count({ where: { vendorId: vendor.id } }),
      this.prisma.product.count({ where: { vendorId: vendor.id, status: ProductStatus.ACTIVE } }),
      this.prisma.product.count({ where: { vendorId: vendor.id, status: ProductStatus.ACTIVE, stock: { gt: 0, lte: 5 } } }),
      this.prisma.product.count({ where: { vendorId: vendor.id, status: ProductStatus.ACTIVE, stock: 0 } }),
      this.prisma.vendorOrder.groupBy({
        by: ['status'],
        where: { vendorId: vendor.id },
        _count: { _all: true },
      }),
      this.prisma.vendorOrder.aggregate({
        where: {
          vendorId: vendor.id,
          order: {
            status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] },
            payment: { is: { status: 'SUCCESS' } },
          },
        },
        _sum: { subtotal: true },
        _count: { _all: true },
      }),
      this.prisma.vendorOrder.findMany({
        where: {
          vendorId: vendor.id,
          createdAt: { gte: previousPeriodStart },
          order: {
            status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] },
            payment: { is: { status: 'SUCCESS' } },
          },
        },
        select: { createdAt: true, subtotal: true },
      }),
      this.prisma.orderItem.groupBy({
        by: ['productId'],
        where: {
          vendorId: vendor.id,
          order: {
            createdAt: { gte: currentPeriodStart },
            status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] },
            payment: { is: { status: PaymentStatus.SUCCESS } },
          },
        },
        _sum: { quantity: true, lineTotal: true },
        _count: { _all: true },
      }),
    ]);

    const productSales = await this.prisma.product.findMany({
      where: { vendorId: vendor.id, id: { in: productSalesGroups.map(item => item.productId) } },
      select: { id: true, name: true, images: true, stock: true, status: true },
    });
    const productSalesById = new Map(productSales.map(product => [product.id, product]));
    const topProducts = productSalesGroups
      .map(item => {
        const product = productSalesById.get(item.productId);
        if (!product) return null;
        return {
          productId: product.id,
          name: product.name,
          image: product.images[0] ?? null,
          stock: product.stock,
          status: product.status,
          unitsSold: item._sum.quantity ?? 0,
          grossSales: Number(item._sum.lineTotal ?? 0),
          orderLines: item._count._all,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => b.grossSales - a.grossSales)
      .slice(0, 10);

    const [completedVendorOrders, deliveredVendorOrders, returnRequests, reviewSummary] = await Promise.all([
      this.prisma.vendorOrder.count({
        where: {
          vendorId: vendor.id,
          status: { in: [VendorOrderStatus.DELIVERED, VendorOrderStatus.CANCELLED] },
          updatedAt: { gte: performanceWindowStart },
          order: { status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] }, payment: { is: { status: PaymentStatus.SUCCESS } } },
        },
      }),
      this.prisma.vendorOrder.count({
        where: {
          vendorId: vendor.id,
          status: VendorOrderStatus.DELIVERED,
          updatedAt: { gte: performanceWindowStart },
          order: { status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] }, payment: { is: { status: PaymentStatus.SUCCESS } } },
        },
      }),
      this.prisma.returnRequest.count({
        where: {
          vendorOrder: { vendorId: vendor.id },
          requestedAt: { gte: performanceWindowStart },
          order: { status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] }, payment: { is: { status: PaymentStatus.SUCCESS } } },
        },
      }),
      this.prisma.productReview.aggregate({
        where: { product: { vendorId: vendor.id }, status: 'APPROVED', createdAt: { gte: performanceWindowStart } },
        _avg: { rating: true },
        _count: { _all: true },
      }),
    ]);

    const dailySales = new Map<string, number>();
    let currentPeriodGross = 0;
    let previousPeriodGross = 0;
    for (const sale of trendOrders) {
      const amount = Number(sale.subtotal ?? 0);
      if (sale.createdAt >= currentPeriodStart) {
        currentPeriodGross += amount;
        const day = sale.createdAt.toISOString().slice(0, 10);
        dailySales.set(day, (dailySales.get(day) ?? 0) + amount);
      } else {
        previousPeriodGross += amount;
      }
    }
    const salesTrend = Array.from({ length: 30 }, (_, index) => {
      const day = new Date(currentPeriodStart);
      day.setDate(currentPeriodStart.getDate() + index);
      const date = day.toISOString().slice(0, 10);
      return { date, amount: Number((dailySales.get(date) ?? 0).toFixed(2)) };
    });
    const salesChangePercent = previousPeriodGross > 0
      ? Number((((currentPeriodGross - previousPeriodGross) / previousPeriodGross) * 100).toFixed(1))
      : null;

    const cancelledVendorOrders = Math.max(0, completedVendorOrders - deliveredVendorOrders);
    const completionRate = completedVendorOrders > 0 ? deliveredVendorOrders / completedVendorOrders : null;
    const returnRate = deliveredVendorOrders > 0 ? Math.min(1, returnRequests / deliveredVendorOrders) : null;
    const averageRating = reviewSummary._avg.rating == null ? null : Number(reviewSummary._avg.rating.toFixed(2));
    const hasPerformanceSample = completedVendorOrders >= 5 && reviewSummary._count._all >= 3;
    const performanceScore = hasPerformanceSample
      ? Math.round(((completionRate ?? 0) * 40) + ((1 - (returnRate ?? 0)) * 30) + (((averageRating ?? 0) / 5) * 30))
      : null;

    const fulfilment = { PENDING: 0, PROCESSING: 0, SHIPPED: 0, DELIVERED: 0, CANCELLED: 0 };
    for (const group of orderStatuses) {
      if (Object.prototype.hasOwnProperty.call(fulfilment, group.status)) {
        fulfilment[group.status as keyof typeof fulfilment] = group._count._all;
      }
    }

    return {
      products: {
        total: productCount,
        active: activeProductCount,
        lowStock: lowStockProductCount,
        outOfStock: outOfStockProductCount,
      },
      orders: fulfilment,
      paidOrders: paidSales._count._all,
      grossPaidOrderValue: Number(paidSales._sum.subtotal ?? 0),
      productPerformance: { periodDays: 30, topProducts },
      salesPerformance: {
        periodDays: 30,
        currentPeriodGross: Number(currentPeriodGross.toFixed(2)),
        previousPeriodGross: Number(previousPeriodGross.toFixed(2)),
        changePercent: salesChangePercent,
        dailyGross: salesTrend,
      },
      performanceInsights: {
        periodDays: 90,
        score: performanceScore,
        scoreStatus: hasPerformanceSample ? 'READY' : 'BUILDING_DATA',
        completedOrders: completedVendorOrders,
        deliveredOrders: deliveredVendorOrders,
        cancelledOrders: cancelledVendorOrders,
        fulfilmentRatePercent: completionRate == null ? null : Number((completionRate * 100).toFixed(1)),
        returnRequests,
        returnRatePercent: returnRate == null ? null : Number((returnRate * 100).toFixed(1)),
        approvedReviewCount: reviewSummary._count._all,
        averageRating,
        scoreNote: 'The score is an operational indicator based on paid order completion (40%), return-request rate (30%), and approved product ratings (30%). It is shown only after at least five completed paid orders and three approved reviews in the 90-day window. It does not determine payouts or account status.',
      },
      currency: 'NGN',
      revenueNote: 'Gross value of orders with confirmed successful payment. This is not a payout or settlement balance.',
    };
  }


  private async queryLedger(where: Prisma.VendorLedgerEntryWhereInput, query: Record<string, string | undefined>) {
    const requestedPage = Number(query.page ?? 1);
    const requestedLimit = Number(query.limit ?? 25);
    const page = Number.isInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1;
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : 25;
    const [items, total, grouped] = await Promise.all([
      this.prisma.vendorLedgerEntry.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, entryType: true, amount: true, currency: true,
          description: true, createdAt: true,
          vendor: { select: { id: true, name: true } },
          order: { select: { id: true, orderNumber: true } },
          vendorOrder: { select: { id: true, status: true } },
          payment: { select: { provider: true, providerRef: true } },
        },
      }),
      this.prisma.vendorLedgerEntry.count({ where }),
      this.prisma.vendorLedgerEntry.groupBy({
        by: ['entryType'],
        where,
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);
    return {
      items,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
      totalsByType: grouped.map(item => ({
        entryType: item.entryType,
        amount: Number(item._sum.amount ?? 0),
        count: item._count._all,
      })),
      note: 'This is an immutable allocation register, not a payout instruction. Seller credits and commission are recorded only when an administrator has configured the commission policy and payment is confirmed. Delivery eligibility and actual bank payouts are separate controls.',
    };
  }

  async getMyLedger(userId: string, query: Record<string, string | undefined>) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { ownerId: userId },
      select: { id: true, status: true },
    });
    if (!vendor) throw new NotFoundException('Vendor account not found.');
    if (vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException('Your seller account must be approved to view financial records.');
    }
    return this.queryLedger({ vendorId: vendor.id }, query);
  }


  async getAdminFinancialSummary() {
    const [ledger, payouts, settings] = await Promise.all([
      this.prisma.vendorLedgerEntry.groupBy({
        by: ['entryType'],
        _sum: { amount: true },
        _count: { _all: true },
      }),
      this.prisma.vendorPayoutRequest.groupBy({
        by: ['status'],
        _sum: { amount: true },
        _count: { _all: true },
      }),
      this.prisma.storeSettings.findFirst({
        select: { platformCommissionPercent: true },
      }),
    ]);
    return {
      currency: 'NGN',
      ledgerTotalsByType: ledger.map(item => ({
        entryType: item.entryType,
        amount: Number(item._sum.amount ?? 0),
        count: item._count._all,
      })),
      payoutRequestsByStatus: payouts.map(item => ({
        status: item.status,
        requestedAmount: Number(item._sum.amount ?? 0),
        count: item._count._all,
      })),
      commissionPolicyPercent: settings?.platformCommissionPercent == null
        ? null
        : Number(settings.platformCommissionPercent),
      note: 'Ledger totals are posted accounting entries. Payout request totals are workflow amounts, not proof of bank settlement. Confirm settlement from the immutable seller payout ledger and provider or external bank evidence.',
    };
  }

  async listLedgerForAdmin(query: Record<string, string | undefined>) {
    const where: Prisma.VendorLedgerEntryWhereInput = {};
    if (query.vendorId?.trim()) where.vendorId = query.vendorId.trim().slice(0, 128);
    if (query.entryType?.trim()) {
      if (!Object.values(VendorLedgerEntryType).includes(query.entryType.trim() as VendorLedgerEntryType)) {
        throw new BadRequestException('Invalid ledger entry type.');
      }
      where.entryType = query.entryType.trim() as VendorLedgerEntryType;
    }
    return this.queryLedger(where, query);
  }

  async getMine(userId: string) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { ownerId: userId },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        businessType: true,
        businessAddress: true,
        contactPhone: true,
        contactEmail: true,
        status: true,
        reviewNote: true,
        reviewedAt: true,
        createdAt: true,
      },
    });
    if (!vendor) throw new NotFoundException('No vendor application was found for this account.');
    return vendor;
  }

  async listAgreementAcceptances(query: Record<string, string | undefined>) {
    const requestedPage = Number(query.page ?? 1);
    const requestedLimit = Number(query.limit ?? 25);
    const page = Number.isInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1;
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : 25;
    const type = query.type?.trim();
    if (type && type !== 'ALL' && !Object.values(MarketplaceAgreementType).includes(type as MarketplaceAgreementType)) throw new BadRequestException('Invalid agreement type.');
    const where: Prisma.MarketplaceAgreementAcceptanceWhereInput = type && type !== 'ALL' ? { agreementType: type as MarketplaceAgreementType } : {};
    const [items, total, grouped] = await Promise.all([
      this.prisma.marketplaceAgreementAcceptance.findMany({ where, orderBy: [{ acceptedAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit,
        select: { id: true, agreementType: true, version: true, acceptedAt: true, user: { select: { id: true, email: true, firstName: true, lastName: true, role: true } } } }),
      this.prisma.marketplaceAgreementAcceptance.count({ where }),
      this.prisma.marketplaceAgreementAcceptance.groupBy({ by: ['agreementType', 'version'], _count: { _all: true } }),
    ]);
    return { items, total, page, limit, pages: Math.ceil(total / limit), totalsByAgreement: grouped.map(item => ({ agreementType: item.agreementType, version: item.version, count: item._count._all })) };
  }

  async listApplications(query: Record<string, string | undefined>) {
    const where: Prisma.VendorWhereInput = {};
    const status = query.status?.trim();
    if (status && status !== 'ALL') {
      if (!Object.values(VendorStatus).includes(status as VendorStatus)) {
        throw new BadRequestException('Invalid vendor application status.');
      }
      where.status = status as VendorStatus;
    }
    const term = query.q?.trim().slice(0, 100);
    if (term) {
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { contactEmail: { contains: term, mode: 'insensitive' } },
        { contactPhone: { contains: term, mode: 'insensitive' } },
        { businessType: { contains: term, mode: 'insensitive' } },
        { owner: { is: { email: { contains: term, mode: 'insensitive' } } } },
        { owner: { is: { firstName: { contains: term, mode: 'insensitive' } } } },
        { owner: { is: { lastName: { contains: term, mode: 'insensitive' } } } },
      ];
    }
    const pageValue = Number(query.page ?? 1);
    const limitValue = Number(query.limit ?? 25);
    const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
    const limit = Number.isInteger(limitValue) && limitValue > 0 ? Math.min(limitValue, 100) : 25;

    const [items, total] = await this.prisma.$transaction([
      this.prisma.vendor.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, name: true, slug: true, businessType: true, description: true,
          businessAddress: true, contactPhone: true, contactEmail: true, status: true,
          reviewNote: true, createdAt: true,
          owner: { select: { ...vendorOwnerSelect, emailVerifiedAt: true } },
          businessVerification: { select: { id: true, status: true, submittedAt: true, reviewNote: true } },
          statusHistory: {
            orderBy: { createdAt: 'desc' }, take: 10,
            select: { id: true, fromStatus: true, toStatus: true, note: true, changedById: true, createdAt: true },
          },
        },
      }),
      this.prisma.vendor.count({ where }),
    ]);
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }


  async listPublicStores(query: Record<string, string | undefined>) {
    const pageValue = Number(query.page ?? 1);
    const limitValue = Number(query.limit ?? 20);
    const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
    const limit = Number.isInteger(limitValue) && limitValue > 0 ? Math.min(limitValue, 50) : 20;
    const where: Prisma.VendorWhereInput = { status: VendorStatus.APPROVED };
    const term = query.q?.trim().slice(0, 100);
    if (term) {
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
        { businessType: { contains: term, mode: 'insensitive' } },
      ];
    }

    const now = new Date();
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vendor.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          name: true,
          slug: true,
          description: true,
          businessType: true,
          createdAt: true,
          _count: { select: { products: { where: { status: ProductStatus.ACTIVE, OR: [{ publishAt: null }, { publishAt: { lte: now } }] } } } },
        },
      }),
      this.prisma.vendor.count({ where }),
    ]);
    return { items, page, limit, total, pages: Math.ceil(total / limit) };
  }

  async getPublicStore(slug: string) {
    const now = new Date();
    const store = await this.prisma.vendor.findFirst({
      where: { slug, status: VendorStatus.APPROVED },
      select: {
        id: true, name: true, slug: true, description: true, businessType: true, createdAt: true,
        businessVerification: { select: { status: true } },
      },
    });
    if (!store) throw new NotFoundException('Store not found.');

    const visibleProducts: Prisma.ProductWhereInput = {
      vendorId: store.id,
      status: ProductStatus.ACTIVE,
      OR: [{ publishAt: null }, { publishAt: { lte: now } }],
    };
    const productSelect = { category: { select: { id: true, name: true, slug: true } } } as const;
    const [regularProducts, newArrivalProducts, specialOfferProducts, activeProductCount, reviews, deliveredOrderCount] = await Promise.all([
      this.prisma.product.findMany({ where: { ...visibleProducts, displaySection: ProductDisplaySection.STANDARD }, orderBy: { createdAt: 'desc' }, take: 50, include: productSelect }),
      this.prisma.product.findMany({ where: { ...visibleProducts, displaySection: ProductDisplaySection.NEW_ARRIVAL }, orderBy: { createdAt: 'desc' }, take: 50, include: productSelect }),
      this.prisma.product.findMany({ where: { ...visibleProducts, displaySection: ProductDisplaySection.SPECIAL_OFFER }, orderBy: { createdAt: 'desc' }, take: 50, include: productSelect }),
      this.prisma.product.count({ where: visibleProducts }),
      this.prisma.productReview.aggregate({
        where: { verifiedPurchase: true, status: 'APPROVED', product: { vendorId: store.id } },
        _avg: { rating: true }, _count: { _all: true },
      }),
      this.prisma.vendorOrder.count({ where: { vendorId: store.id, status: OrderStatus.DELIVERED } }),
    ]);

    return {
      ...store,
      products: [...regularProducts, ...newArrivalProducts, ...specialOfferProducts],
      activeProductCount,
      productSections: {
        STANDARD: regularProducts,
        NEW_ARRIVAL: newArrivalProducts,
        SPECIAL_OFFER: specialOfferProducts,
      },
      reputation: {
        averageRating: Number(reviews._avg.rating ?? 0),
        verifiedReviewCount: reviews._count._all,
        deliveredOrderCount,
        businessVerified: store.businessVerification?.status === BusinessVerificationStatus.VERIFIED,
      },
    };
  }

  async updateVendorProfile(vendorId: string, dto: UpdateVendorProfileDto) {
    const current = await this.prisma.vendor.findUnique({
      where: { id: vendorId }, select: { id: true },
    });
    if (!current) throw new NotFoundException('Vendor account not found.');
    try {
      const vendor = await this.prisma.vendor.update({
        where: { id: vendorId },
        data: {
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          businessType: dto.businessType.trim(),
          businessAddress: dto.businessAddress.trim(),
          contactPhone: dto.contactPhone.trim(),
          contactEmail: dto.contactEmail.trim().toLowerCase(),
        },
        select: {
          id: true, name: true, slug: true, description: true, businessType: true,
          businessAddress: true, contactPhone: true, contactEmail: true, status: true,
          updatedAt: true,
        },
      });
      return { message: 'Vendor business profile updated.', vendor };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('The updated vendor details conflict with an existing record.');
      }
      throw error;
    }
  }

  async changeStatus(adminId: string, vendorId: string, dto: ManageVendorStatusDto) {
    const current = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
      select: { id: true, ownerId: true, status: true, name: true },
    });
    if (!current) throw new NotFoundException('Vendor account not found.');
    const nextStatus = dto.status as VendorStatus;
    const allowed = current.status === VendorStatus.APPROVED
      ? nextStatus === VendorStatus.SUSPENDED
      : current.status === VendorStatus.SUSPENDED && nextStatus === VendorStatus.APPROVED;
    if (!allowed) {
      throw new ConflictException('Only approved vendors can be suspended, and only suspended vendors can be reinstated.');
    }

    const vendor = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.vendor.updateMany({
        where: { id: vendorId, status: current.status },
        data: {
          status: nextStatus,
          reviewNote: dto.reviewNote?.trim() || null,
          reviewedAt: new Date(),
          reviewedById: adminId,
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('This vendor status changed. Refresh and try again.');
      }
      await tx.vendorStatusHistory.create({
        data: {
          vendorId,
          fromStatus: current.status,
          toStatus: nextStatus,
          note: dto.reviewNote?.trim() || null,
          changedById: adminId,
        },
      });
      await tx.notification.create({
        data: {
          userId: current.ownerId,
          type: nextStatus === VendorStatus.SUSPENDED ? 'VENDOR_SUSPENDED' : 'VENDOR_REINSTATED',
          title: nextStatus === VendorStatus.SUSPENDED ? 'Vendor account suspended' : 'Vendor account reinstated',
          message: nextStatus === VendorStatus.SUSPENDED
            ? `Your store "${current.name}" has been suspended. ${dto.reviewNote?.trim() || 'Contact marketplace support for assistance.'}`
            : `Your store "${current.name}" has been reinstated. You can access your seller workspace again.`,
          href: '/vendor',
        },
      });
      return tx.vendor.findUniqueOrThrow({
        where: { id: vendorId },
        select: { id: true, name: true, slug: true, status: true, reviewNote: true, reviewedAt: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    try {
      await this.webhooks.publishEvent('vendor.status_changed', {
        vendorId: vendor.id, storeName: vendor.name, slug: vendor.slug, status: vendor.status,
        changedAt: vendor.reviewedAt?.toISOString() ?? null,
      });
    } catch { /* Keep vendor status changes committed if webhook queuing fails. */ }
    return {
      message: nextStatus === VendorStatus.SUSPENDED ? 'Vendor account suspended.' : 'Vendor account reinstated.',
      vendor,
    };
  }


  async getBusinessVerification(userId: string) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { ownerId: userId },
      select: { id: true, businessVerification: true },
    });
    if (!vendor) throw new NotFoundException('Vendor application not found.');
    return vendor.businessVerification ?? { status: 'NOT_SUBMITTED' };
  }

  private async verifiedApplicant(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId }, select: { emailVerifiedAt: true, isActive: true },
    });
    if (!user?.isActive) throw new ForbiddenException('An active account is required.');
    if (!user.emailVerifiedAt) {
      throw new ForbiddenException('Verify your account email before submitting business documents.');
    }
    const vendor = await this.prisma.vendor.findUnique({
      where: { ownerId: userId }, select: { id: true },
    });
    if (!vendor) throw new NotFoundException('Vendor application not found.');
    return vendor;
  }

  async uploadBusinessDocument(userId: string, file: { buffer: Buffer; mimetype: string; size: number }) {
    const vendor = await this.verifiedApplicant(userId);
    if (!this.businessStorage) throw new ForbiddenException('Private document storage is unavailable.');
    return this.businessStorage.upload(vendor.id, file);
  }

  async submitBusinessVerification(userId: string, dto: SubmitBusinessVerificationDto) {
    const vendor = await this.verifiedApplicant(userId);
    const existing = await this.prisma.vendorBusinessVerification.findUnique({
      where: { vendorId: vendor.id }, select: { id: true, status: true },
    });
    if (existing?.status === BusinessVerificationStatus.VERIFIED) {
      throw new ConflictException('This business has already been verified.');
    }
    const saved = await this.prisma.$transaction(async tx => {
      const record = await tx.vendorBusinessVerification.upsert({
        where: { vendorId: vendor.id },
        create: {
          vendorId: vendor.id,
          legalBusinessName: dto.legalBusinessName.trim(),
          cacRegistrationNumber: dto.cacRegistrationNumber.trim().toUpperCase(),
          businessAddress: dto.businessAddress.trim(),
          status: BusinessVerificationStatus.PENDING,
          submittedAt: new Date(),
          history: { create: {
            fromStatus: null,
            toStatus: BusinessVerificationStatus.PENDING,
            note: 'CAC business verification submitted by seller',
            changedById: userId,
          } },
        },
        update: {
          legalBusinessName: dto.legalBusinessName.trim(),
          cacRegistrationNumber: dto.cacRegistrationNumber.trim().toUpperCase(),
          businessAddress: dto.businessAddress.trim(),
          status: BusinessVerificationStatus.PENDING,
          submittedAt: new Date(),
          reviewedAt: null,
          reviewedById: null,
          reviewNote: null,
        },
      });
      if (existing) {
        await tx.vendorBusinessVerificationHistory.create({
          data: {
            verificationId: record.id,
            fromStatus: existing.status,
            toStatus: BusinessVerificationStatus.PENDING,
            note: 'Seller resubmitted corrected CAC business evidence',
            changedById: userId,
          },
        });
      }
      await tx.notification.create({
        data: {
          userId,
          type: 'BUSINESS_VERIFICATION_SUBMITTED',
          title: 'Business verification submitted',
          message: 'Your CAC registration details have been submitted for manual review.',
          href: '/vendor',
        },
      });
      return record;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { message: 'Your business verification has been submitted for manual review.', verification: saved };
  }

  async listBusinessVerifications(query: Record<string, string | undefined>) {
    const where: Prisma.VendorBusinessVerificationWhereInput = {};
    const status = query.status?.trim();
    if (status && status !== 'ALL') {
      if (!Object.values(BusinessVerificationStatus).includes(status as BusinessVerificationStatus)) {
        throw new BadRequestException('Invalid business verification status.');
      }
      where.status = status as BusinessVerificationStatus;
    }
    const pageValue = Number(query.page ?? 1);
    const limitValue = Number(query.limit ?? 25);
    const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
    const limit = Number.isInteger(limitValue) && limitValue > 0 ? Math.min(limitValue, 100) : 25;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vendorBusinessVerification.findMany({
        where, orderBy: { submittedAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        select: {
          id: true, legalBusinessName: true, cacRegistrationNumber: true, businessAddress: true,
          status: true, submittedAt: true, reviewedAt: true, reviewNote: true,
          vendor: { select: { id: true, name: true, status: true, contactEmail: true, owner: { select: { id: true, email: true, firstName: true, lastName: true, emailVerifiedAt: true } } } },
        },
      }),
      this.prisma.vendorBusinessVerification.count({ where }),
    ]);
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async reviewBusinessVerification(adminId: string, verificationId: string, dto: ReviewBusinessVerificationDto) {
    const current = await this.prisma.vendorBusinessVerification.findUnique({
      where: { id: verificationId }, select: { id: true, status: true, vendorId: true, vendor: { select: { ownerId: true } } },
    });
    if (!current) throw new NotFoundException('Business verification record not found.');
    if (current.status !== BusinessVerificationStatus.PENDING && current.status !== BusinessVerificationStatus.NEEDS_CORRECTION) {
      throw new ConflictException('Only pending or correction-requested business records can be reviewed.');
    }
    const nextStatus = dto.status as BusinessVerificationStatus;
    const note = dto.reviewNote?.trim() || null;
    if (nextStatus === BusinessVerificationStatus.VERIFIED && (!note || note.length < 8)) {
      throw new BadRequestException('Record the official CAC lookup result before verifying this business.');
    }
    const updated = await this.prisma.$transaction(async tx => {
      const changed = await tx.vendorBusinessVerification.updateMany({
        where: { id: verificationId, status: current.status },
        data: { status: nextStatus, reviewNote: note, reviewedAt: new Date(), reviewedById: adminId },
      });
      if (changed.count !== 1) throw new ConflictException('This business verification changed. Refresh and try again.');
      await tx.vendorBusinessVerificationHistory.create({
        data: { verificationId, fromStatus: current.status, toStatus: nextStatus, note, changedById: adminId },
      });
      await tx.notification.create({
        data: {
          userId: current.vendor.ownerId,
          type: `BUSINESS_VERIFICATION_${nextStatus}`,
          title: nextStatus === BusinessVerificationStatus.VERIFIED ? 'Business verification approved' : nextStatus === BusinessVerificationStatus.NEEDS_CORRECTION ? 'Business details need correction' : 'Business verification rejected',
          message: nextStatus === BusinessVerificationStatus.VERIFIED
            ? 'Your CAC business details have been checked against official records. Your seller application can now proceed to its final review.'
            : note || 'Please review your business verification and contact marketplace support if you need assistance.',
          href: '/vendor',
        },
      });
      return tx.vendorBusinessVerification.findUniqueOrThrow({
        where: { id: verificationId },
        select: { id: true, status: true, reviewNote: true, reviewedAt: true, reviewedById: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { message: 'Business verification review saved.', verification: updated };
  }

  async review(adminId: string, vendorId: string, dto: ReviewVendorDto) {
    const current = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
      select: { id: true, status: true, owner: { select: { emailVerifiedAt: true } }, businessVerification: { select: { status: true } } },
    });
    if (!current) throw new NotFoundException('Vendor application not found.');
    if (current.status !== VendorStatus.PENDING) {
      throw new ConflictException('Only pending vendor applications can be reviewed.');
    }

    const nextStatus = dto.status as VendorStatus;
    if (nextStatus === VendorStatus.APPROVED && !current.owner?.emailVerifiedAt) {
      throw new ConflictException('The seller must verify their email address before approval.');
    }
    if (nextStatus === VendorStatus.APPROVED && current.businessVerification?.status !== BusinessVerificationStatus.VERIFIED) {
      throw new ConflictException('CAC business verification must be completed before seller approval.');
    }
    const vendor = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.vendor.updateMany({
        where: { id: vendorId, status: VendorStatus.PENDING },
        data: {
          status: nextStatus,
          reviewNote: dto.reviewNote?.trim() || null,
          reviewedAt: new Date(),
          reviewedById: adminId,
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('This vendor application has already been reviewed.');
      }

      const updated = await tx.vendor.findUniqueOrThrow({
        where: { id: vendorId },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          reviewNote: true,
          reviewedAt: true,
          ownerId: true,
        },
      });
      if (nextStatus === VendorStatus.APPROVED) {
        await tx.user.update({
          where: { id: updated.ownerId },
          data: { role: UserRole.VENDOR },
        });
      }
      await tx.vendorStatusHistory.create({
        data: {
          vendorId,
          fromStatus: current.status,
          toStatus: nextStatus,
          note: dto.reviewNote?.trim() || null,
          changedById: adminId,
        },
      });
      await tx.notification.create({
        data: {
          userId: updated.ownerId,
          type: nextStatus === VendorStatus.APPROVED ? 'VENDOR_APPLICATION_APPROVED' : 'VENDOR_APPLICATION_REJECTED',
          title: nextStatus === VendorStatus.APPROVED ? 'Seller application approved' : 'Seller application needs changes',
          message: nextStatus === VendorStatus.APPROVED
            ? 'Your seller application for "' + updated.name + '" has been approved. You can now access your seller workspace and publish your own product listings. Marketplace administrators may intervene only when a listing breaches marketplace standards.'
            : 'Your seller application for "' + updated.name + '" was not approved. ' + (dto.reviewNote?.trim() || 'Please contact marketplace support for guidance before resubmitting.'),
          href: '/vendor',
        },
      });
      return updated;
    });

    try {
      await this.webhooks.publishEvent(nextStatus === VendorStatus.APPROVED ? 'vendor.approved' : 'vendor.rejected', {
        vendorId: vendor.id, storeName: vendor.name, slug: vendor.slug, status: vendor.status,
        reviewedAt: vendor.reviewedAt?.toISOString() ?? null,
      });
    } catch { /* Do not undo a committed vendor application review. */ }
    return {
      message: nextStatus === VendorStatus.APPROVED
        ? 'Vendor application approved.'
        : 'Vendor application rejected.',
      vendor,
    };
  }
}
