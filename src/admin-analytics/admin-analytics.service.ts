import { BadRequestException, Injectable } from '@nestjs/common';
import { OrderStatus, PaymentStatus, Prisma, VendorLedgerEntryType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AdminAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(query: { from?: string; to?: string; currency?: string }) {
    const parseDate = (value: string | undefined, label: string) => {
      if (!value) return undefined;
      if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) throw new BadRequestException(`Invalid ${label} date. Use YYYY-MM-DD.`);
      const date = new Date(`${value}T00:00:00.000Z`);
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new BadRequestException(`Invalid ${label} date.`);
      return date;
    };
    const from = parseDate(query.from, 'start');
    const to = parseDate(query.to, 'end');
    if (from && to && from > to) throw new BadRequestException('Start date cannot be after end date.');
    if (from && to && to.getTime() - from.getTime() > 366 * 86400000) throw new BadRequestException('Report range cannot exceed 366 days.');
    const currency = (query.currency || 'NGN').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('Currency must be a three-letter ISO code.');
    const createdAt: Prisma.DateTimeFilter = {
      ...(from ? { gte: from } : {}),
      ...(to ? { lt: new Date(to.getTime() + 86400000) } : {}),
    };
    const range = { createdAt, currency };
    const orderWhere: Prisma.OrderWhereInput = range;
    const paymentWhere: Prisma.PaymentWhereInput = range;
    const [ordersByStatus, paymentsByStatus, paidOrders, refunds, ledgerGroups, orderCount, paymentCount] = await Promise.all([
      this.prisma.order.groupBy({ by: ['status'], where: orderWhere, _count: { _all: true }, _sum: { total: true } }),
      this.prisma.payment.groupBy({ by: ['status'], where: paymentWhere, _count: { _all: true }, _sum: { amount: true } }),
      this.prisma.order.findMany({
        where: { ...orderWhere, status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] }, payment: { is: { status: PaymentStatus.SUCCESS } } },
        select: { id: true, total: true, createdAt: true, items: { select: { vendorId: true, lineTotal: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.refundRequest.aggregate({
        where: { status: 'COMPLETED', currency, requestedAt: createdAt },
        _sum: { amount: true }, _count: { _all: true },
      }),
      this.prisma.vendorLedgerEntry.groupBy({
        by: ['vendorId', 'entryType'], where: { ...range, entryType: { in: [VendorLedgerEntryType.SELLER_CREDIT, VendorLedgerEntryType.MARKETPLACE_COMMISSION] } },
        _sum: { amount: true }, _count: { _all: true },
      }),
      this.prisma.order.count({ where: orderWhere }),
      this.prisma.payment.count({ where: paymentWhere }),
    ]);

    const grossSales = paidOrders.reduce((sum, order) => sum + Number(order.total), 0);
    const refundTotal = Number(refunds._sum.amount || 0);
    const paidCount = paidOrders.length;
    const trendMap = new Map<string, { orders: number; sales: number }>();
    for (const order of paidOrders) {
      const day = order.createdAt.toISOString().slice(0, 10);
      const current = trendMap.get(day) || { orders: 0, sales: 0 };
      current.orders += 1;
      current.sales += Number(order.total);
      trendMap.set(day, current);
    }

    const vendorIds = [...new Set(ledgerGroups.map(item => item.vendorId))];
    const vendorRecords = vendorIds.length ? await this.prisma.vendor.findMany({
      where: { id: { in: vendorIds } }, select: { id: true, name: true },
    }) : [];
    const vendorNames = new Map(vendorRecords.map(item => [item.id, item.name]));
    const vendorMap = new Map<string, { vendorId: string; vendorName: string; sellerCredits: number; marketplaceCommission: number; ledgerEntries: number }>();
    for (const item of ledgerGroups) {
      const current = vendorMap.get(item.vendorId) || { vendorId: item.vendorId, vendorName: vendorNames.get(item.vendorId) || 'Seller', sellerCredits: 0, marketplaceCommission: 0, ledgerEntries: 0 };
      if (item.entryType === VendorLedgerEntryType.SELLER_CREDIT) current.sellerCredits += Number(item._sum.amount || 0);
      if (item.entryType === VendorLedgerEntryType.MARKETPLACE_COMMISSION) current.marketplaceCommission += Number(item._sum.amount || 0);
      current.ledgerEntries += item._count._all;
      vendorMap.set(item.vendorId, current);
    }
    const statusCount = (items: typeof ordersByStatus) => Object.fromEntries(items.map(item => [item.status, item._count._all]));
    const paymentBreakdown = paymentsByStatus.map(item => ({ status: item.status, count: item._count._all, amount: Number(item._sum.amount || 0) }));
    return {
      generatedAt: new Date().toISOString(), from: from?.toISOString() || null, to: to?.toISOString() || null, currency,
      summary: {
        totalOrders: orderCount, totalPaymentRecords: paymentCount, paidOrders: paidCount,
        grossSales, completedRefunds: refundTotal, netRevenue: grossSales - refundTotal,
        averageOrderValue: paidCount ? grossSales / paidCount : 0, refundCount: refunds._count._all,
      },
      ordersByStatus: statusCount(ordersByStatus),
      paymentsByStatus: paymentBreakdown,
      revenueTrend: [...trendMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, ...value })),
      vendorPerformance: [...vendorMap.values()].sort((a, b) => b.sellerCredits - a.sellerCredits).slice(0, 20),
      definitions: {
        grossSales: 'Sum of order totals for orders with a successful payment, excluding cancelled and fully refunded orders.',
        completedRefunds: 'Completed refund requests recorded in the selected request-date range.',
        netRevenue: 'Gross sales less completed refunds. This is marketplace sales, not accounting profit or seller payable.',
        vendorPerformance: 'Posted seller-credit and marketplace-commission ledger entries only; not inferred from order totals.',
        timezone: 'Date filters use UTC calendar days.',
      },
    };
  }
}
