import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderOperationalCasePriority, OrderOperationalCaseStatus, OrderOperationalCaseType, OrderStatus, UserRole, PaymentMethod, PaymentStatus, Prisma, ProductStatus, VendorOrderStatus, VendorStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { notifyBackInStockSubscribers } from '../products/back-in-stock.util';
import { CreateOrderDto } from './dto/create-order.dto';
import { normalizeShippingState } from '../shipping/shipping-destination';
import { CouponsService } from '../coupons/coupons.service';
import { NexaWebhookDeliveryService } from '../marketplace-plugins/nexa-webhook-delivery.service';

const orderInclude = {
  items: {
    include: {
      product: { select: { id: true, name: true, slug: true, images: true } },
      vendor: { select: { id: true, name: true, slug: true } },
    },
  },
  payment: { select: { status: true, provider: true, providerRef: true, transferReference: true, providerChannel: true, providerData: true, attempts: { select: { id: true, providerRef: true, providerChannel: true, status: true, amount: true, currency: true, verifiedAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } } } },
  vendorOrders: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      vendor: { select: { id: true, name: true, slug: true } },
      items: {
        include: {
          product: { select: { id: true, name: true, slug: true, images: true } },
        },
      },
      statusHistory: { orderBy: { createdAt: 'asc' as const } },
    },
  },
} satisfies Prisma.OrderInclude;

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService, private readonly coupons: CouponsService, private readonly webhooks: NexaWebhookDeliveryService) {}


  async listAdminDisputeQueue(filters: { status?: string; page?: string; limit?: string; query?: string } = {}) {
    const status = filters.status?.trim().toUpperCase();
    if (status && status !== 'ALL' && !Object.values(OrderOperationalCaseStatus).includes(status as OrderOperationalCaseStatus)) {
      throw new BadRequestException('Invalid case status filter.');
    }
    const page = Number.parseInt(filters.page || '1', 10);
    const limit = Number.parseInt(filters.limit || '25', 10);
    if (!Number.isSafeInteger(page) || page < 1) throw new BadRequestException('Page must be a positive integer.');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new BadRequestException('Limit must be between 1 and 100.');
    const query = filters.query?.trim().slice(0, 120);
    const where: Prisma.OrderOperationalCaseWhereInput = {};
    if (status && status !== 'ALL') where.status = status as OrderOperationalCaseStatus;
    if (query) where.OR = [
      { summary: { contains: query, mode: 'insensitive' } },
      { order: { is: { orderNumber: { contains: query, mode: 'insensitive' } } } },
    ];
    const [items, total, openCount, reviewCount, resolvedCount, closedCount] = await this.prisma.$transaction([
      this.prisma.orderOperationalCase.findMany({
        where, orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
        skip: (page - 1) * limit, take: limit,
        include: {
          history: { orderBy: { createdAt: 'asc' } },
          order: { select: {
            id: true, orderNumber: true, status: true, createdAt: true, total: true, currency: true,
            customer: { select: { firstName: true, lastName: true, email: true } },
            vendorOrders: { select: { id: true, status: true, vendor: { select: { name: true } } } },
          } },
        },
      }),
      this.prisma.orderOperationalCase.count({ where }),
      this.prisma.orderOperationalCase.count({ where: { ...where, status: OrderOperationalCaseStatus.OPEN } }),
      this.prisma.orderOperationalCase.count({ where: { ...where, status: OrderOperationalCaseStatus.IN_REVIEW } }),
      this.prisma.orderOperationalCase.count({ where: { ...where, status: OrderOperationalCaseStatus.RESOLVED } }),
      this.prisma.orderOperationalCase.count({ where: { ...where, status: OrderOperationalCaseStatus.CLOSED } }),
    ]);
    return {
      items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)),
      counts: { OPEN: openCount, IN_REVIEW: reviewCount, RESOLVED: resolvedCount, CLOSED: closedCount },
    };
  }

  async listVendorOrderCases(userId: string) {
    const vendor = await this.prisma.vendor.findFirst({
      where: { ownerId: userId, status: VendorStatus.APPROVED }, select: { id: true },
    });
    if (!vendor) throw new ForbiddenException('An approved seller account is required to view order issues.');
    return this.prisma.orderOperationalCase.findMany({
      where: { order: { is: { vendorOrders: { some: { vendorId: vendor.id } } } } },
      orderBy: { createdAt: 'desc' },
      include: {
        history: { where: { OR: [{ changedById: userId }, { note: { startsWith: 'Customer submitted an order issue.' } }] }, orderBy: { createdAt: 'asc' } },
        order: { select: {
          orderNumber: true, status: true,
          vendorOrders: { where: { vendorId: vendor.id }, select: { id: true, status: true } },
        } },
      },
    });
  }

  async respondToOrderCase(userId: string, caseId: string, messageInput: string) {
    const message = messageInput?.trim();
    if (!message || message.length < 8 || message.length > 2000) {
      throw new BadRequestException('Seller response must contain 8–2000 characters.');
    }
    return this.prisma.$transaction(async tx => {
      const vendor = await tx.vendor.findFirst({
        where: { ownerId: userId, status: VendorStatus.APPROVED }, select: { id: true },
      });
      if (!vendor) throw new ForbiddenException('An approved seller account is required to respond to order issues.');
      const current = await tx.orderOperationalCase.findFirst({
        where: { id: caseId, order: { is: { vendorOrders: { some: { vendorId: vendor.id } } } } },
        include: { order: { select: { orderNumber: true, customerId: true } } },
      });
      if (!current) throw new NotFoundException('Order issue not found for this seller.');
      if (current.status === OrderOperationalCaseStatus.RESOLVED || current.status === OrderOperationalCaseStatus.CLOSED) {
        throw new ConflictException('This order issue is closed. Contact marketplace support if further action is needed.');
      }
      await tx.orderOperationalCaseHistory.create({
        data: {
          caseId, fromStatus: current.status, toStatus: current.status,
          fromPriority: current.priority, toPriority: current.priority,
          note: `Seller response: ${message}`, changedById: userId,
        },
      });
      await tx.orderOperationalCase.update({ where: { id: caseId }, data: { updatedById: userId } });
      const admins = await tx.user.findMany({ where: { role: UserRole.ADMIN, isActive: true }, select: { id: true } });
      if (admins.length) await tx.notification.createMany({ data: admins.map(admin => ({
        userId: admin.id, type: 'ORDER_DISPUTE', title: 'Seller responded to an order issue',
        message: `A seller responded to the issue for order ${current.order.orderNumber}.`, href: '/admin',
      })) });
      await tx.notification.create({
        data: {
          userId: current.order.customerId, type: 'ORDER_DISPUTE',
          title: 'Seller responded to your order issue',
          message: `A seller has responded to the issue for order ${current.order.orderNumber}.`,
          href: `/orders`,
        },
      });
      return tx.orderOperationalCase.findUniqueOrThrow({
        where: { id: caseId }, include: { history: { orderBy: { createdAt: 'asc' } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listCustomerOrderCases(customerId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      select: { id: true },
    });
    if (!order) throw new NotFoundException('Order not found.');
    return this.prisma.orderOperationalCase.findMany({
      where: { orderId },
      orderBy: { createdAt: 'desc' },
      include: { history: { where: { OR: [{ changedById: customerId }, { note: { startsWith: 'Seller response:' } }] }, orderBy: { createdAt: 'asc' } } },
    });
  }

  async createCustomerOrderCase(customerId: string, orderId: string, dto: {
    caseType: OrderOperationalCaseType;
    summary: string;
  }) {
    const summary = dto.summary.trim();
    if (summary.length < 8 || summary.length > 1000) {
      throw new BadRequestException('Please describe the order issue in 8–1000 characters.');
    }
    if (dto.caseType !== OrderOperationalCaseType.CUSTOMER_DISPUTE && dto.caseType !== OrderOperationalCaseType.DELIVERY_EXCEPTION) {
      throw new BadRequestException('Invalid customer issue type.');
    }
    return this.prisma.$transaction(async tx => {
      const order = await tx.order.findFirst({
        where: { id: orderId, customerId },
        select: { id: true, orderNumber: true, status: true },
      });
      if (!order) throw new NotFoundException('Order not found.');
      if (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.REFUNDED) {
        throw new ConflictException('A case cannot be opened for a cancelled or refunded order.');
      }
      const activeCase = await tx.orderOperationalCase.findFirst({
        where: { orderId, createdById: customerId, status: { in: [OrderOperationalCaseStatus.OPEN, OrderOperationalCaseStatus.IN_REVIEW] } },
        select: { id: true },
      });
      if (activeCase) throw new ConflictException('You already have an open issue for this order. View its status below.');
      const created = await tx.orderOperationalCase.create({
        data: {
          orderId,
          caseType: dto.caseType,
          priority: OrderOperationalCasePriority.NORMAL,
          summary,
          createdById: customerId,
          updatedById: customerId,
        },
      });
      await tx.orderOperationalCaseHistory.create({
        data: {
          caseId: created.id,
          fromStatus: null,
          toStatus: OrderOperationalCaseStatus.OPEN,
          fromPriority: null,
          toPriority: OrderOperationalCasePriority.NORMAL,
          note: 'Customer submitted an order issue.',
          changedById: customerId,
        },
      });
      const admins = await tx.user.findMany({
        where: { role: UserRole.ADMIN, isActive: true },
        select: { id: true },
      });
      if (admins.length) {
        await tx.notification.createMany({
          data: admins.map(admin => ({
            userId: admin.id,
            type: 'ORDER_DISPUTE',
            title: 'Customer order issue reported',
            message: `A customer reported an issue with order ${order.orderNumber}. Review it in the Admin order workspace.`,
            href: '/admin',
          })),
        });
      }
      return tx.orderOperationalCase.findUniqueOrThrow({
        where: { id: created.id },
        include: { history: { orderBy: { createdAt: 'asc' } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listAdminOrderCases(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true } });
    if (!order) throw new NotFoundException('Order not found.');
    return this.prisma.orderOperationalCase.findMany({
      where: { orderId },
      orderBy: { createdAt: 'desc' },
      include: { history: { orderBy: { createdAt: 'asc' } } },
    });
  }

  async createAdminOrderCase(adminId: string, orderId: string, dto: {
    caseType: OrderOperationalCaseType;
    priority?: OrderOperationalCasePriority;
    summary: string;
  }) {
    const summary = dto.summary.trim();
    if (summary.length < 8) throw new BadRequestException('Case summary must contain at least 8 characters.');
    return this.prisma.$transaction(async tx => {
      const order = await tx.order.findUnique({ where: { id: orderId }, select: { id: true, orderNumber: true, customerId: true } });
      if (!order) throw new NotFoundException('Order not found.');
      const priority = dto.priority ?? OrderOperationalCasePriority.NORMAL;
      const created = await tx.orderOperationalCase.create({
        data: {
          orderId,
          caseType: dto.caseType,
          priority,
          summary,
          createdById: adminId,
          updatedById: adminId,
        },
      });
      await tx.orderOperationalCaseHistory.create({
        data: {
          caseId: created.id,
          fromStatus: null,
          toStatus: OrderOperationalCaseStatus.OPEN,
          fromPriority: null,
          toPriority: priority,
          note: 'Operational case opened.',
          changedById: adminId,
        },
      });
      await tx.notification.create({
        data: {
          userId: order.customerId,
          type: 'ORDER_DISPUTE',
          title: 'Marketplace update on your order',
          message: `The marketplace opened a ${dto.caseType.toLowerCase().replaceAll('_', ' ')} case for order ${order.orderNumber}. View your order for details.`,
          href: `/orders/${order.id}`,
        },
      });
      return tx.orderOperationalCase.findUniqueOrThrow({
        where: { id: created.id },
        include: { history: { orderBy: { createdAt: 'asc' } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async updateAdminOrderCase(adminId: string, caseId: string, dto: {
    status?: OrderOperationalCaseStatus;
    priority?: OrderOperationalCasePriority;
    note?: string;
    resolution?: string;
  }) {
    return this.prisma.$transaction(async tx => {
      const current = await tx.orderOperationalCase.findUnique({
        where: { id: caseId },
        include: { order: { select: { id: true, orderNumber: true, customerId: true } } },
      });
      if (!current) throw new NotFoundException('Operational case not found.');
      const nextStatus = dto.status ?? current.status;
      const nextPriority = dto.priority ?? current.priority;
      const note = dto.note?.trim();
      const resolution = dto.resolution?.trim();
      if (dto.note !== undefined && (!note || note.length < 3)) throw new BadRequestException('Internal note must contain at least 3 characters.');
      if ((nextStatus === OrderOperationalCaseStatus.RESOLVED || nextStatus === OrderOperationalCaseStatus.CLOSED)
        && !(resolution || current.resolution)) {
        throw new BadRequestException('A resolution summary is required before resolving or closing a case.');
      }
      if (resolution && resolution.length < 8) throw new BadRequestException('Resolution summary must contain at least 8 characters.');
      const changed = await tx.orderOperationalCase.updateMany({
        where: { id: caseId, status: current.status, priority: current.priority },
        data: {
          status: nextStatus,
          priority: nextPriority,
          ...(resolution ? { resolution } : {}),
          updatedById: adminId,
        },
      });
      if (changed.count !== 1) throw new ConflictException('This case changed. Refresh and try again.');
      await tx.orderOperationalCaseHistory.create({
        data: {
          caseId,
          fromStatus: current.status,
          toStatus: nextStatus,
          fromPriority: current.priority,
          toPriority: nextPriority,
          note: note || resolution || (current.status !== nextStatus ? `Status changed to ${nextStatus}.` : current.priority !== nextPriority ? `Priority changed to ${nextPriority}.` : 'Case updated.'),
          changedById: adminId,
        },
      });
      if (nextStatus !== current.status || nextPriority !== current.priority || resolution) {
        const updateLabel = nextStatus !== current.status
          ? `status is now ${nextStatus.toLowerCase().replaceAll('_', ' ')}`
          : nextPriority !== current.priority ? `priority is now ${nextPriority.toLowerCase()}` : 'has a resolution update';
        await tx.notification.create({
          data: {
            userId: current.order.customerId,
            type: 'ORDER_DISPUTE',
            title: 'Marketplace updated your order issue',
            message: `Your order issue for ${current.order.orderNumber} ${updateLabel}. View your order for details.`,
            href: `/orders/${current.order.id}`,
          },
        });
      }
      return tx.orderOperationalCase.findUniqueOrThrow({
        where: { id: caseId },
        include: { history: { orderBy: { createdAt: 'asc' } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }


  async listCustomerReturns(customerId: string) {
    return this.prisma.returnRequest.findMany({
      where: { customerId },
      orderBy: { requestedAt: 'desc' },
      include: {
        order: { select: { orderNumber: true } },
        vendorOrder: { select: { status: true, vendor: { select: { name: true } } } },
        history: {
          where: { actorRole: { in: ['CUSTOMER', 'VENDOR'] } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  async createCustomerReturn(customerId: string, orderId: string, vendorOrderId: string, dto: {
    requestType: 'RETURN' | 'EXCHANGE';
    reason: string;
    items: { orderItemId: string; quantity: number }[];
  }) {
    const reason = dto.reason?.trim();
    if (!reason || reason.length < 8 || reason.length > 1000) {
      throw new BadRequestException('Please explain the return or exchange reason in 8–1000 characters.');
    }
    if (!Array.isArray(dto.items) || dto.items.length < 1 || dto.items.length > 20) {
      throw new BadRequestException('Select between 1 and 20 order items.');
    }
    const itemIds = dto.items.map(item => item.orderItemId);
    if (new Set(itemIds).size !== itemIds.length || dto.items.some(item =>
      !item.orderItemId || !Number.isSafeInteger(item.quantity) || item.quantity < 1)) {
      throw new BadRequestException('Each selected order item must be unique and have a valid quantity.');
    }

    return this.prisma.$transaction(async tx => {
      const shipment = await tx.vendorOrder.findFirst({
        where: {
          id: vendorOrderId,
          orderId,
          order: { is: { customerId, payment: { is: { status: PaymentStatus.SUCCESS } } } },
        },
        include: {
          order: { select: { id: true, orderNumber: true, customerId: true, status: true } },
          vendor: { select: { id: true, name: true, ownerId: true, status: true } },
          items: { select: { id: true, quantity: true, product: { select: { name: true } } } },
        },
      });
      if (!shipment) throw new NotFoundException('Delivered shipment not found for this order.');
      if (shipment.status !== VendorOrderStatus.DELIVERED || !shipment.deliveredAt) {
        throw new ConflictException('Returns and exchanges can only be requested for delivered shipments.');
      }
      if (shipment.vendor.status !== VendorStatus.APPROVED) {
        throw new ConflictException('This seller is not currently eligible to process a return or exchange.');
      }
      const orderItems = new Map(shipment.items.map(item => [item.id, item]));
      const selectedItems = dto.items.map(item => {
        const purchased = orderItems.get(item.orderItemId);
        if (!purchased) throw new BadRequestException('A selected item does not belong to this delivered seller shipment.');
        if (item.quantity > purchased.quantity) {
          throw new BadRequestException(`Requested quantity exceeds the purchased quantity for ${purchased.product.name}.`);
        }
        return {
          orderItemId: purchased.id,
          productName: purchased.product.name,
          quantity: item.quantity,
        };
      });
      const active = await tx.returnRequest.findFirst({
        where: {
          vendorOrderId,
          status: { in: ['REQUESTED', 'APPROVED', 'IN_TRANSIT', 'RECEIVED'] },
        },
        select: { id: true },
      });
      if (active) throw new ConflictException('A return or exchange request is already active for this shipment.');
      const created = await tx.returnRequest.create({
        data: {
          orderId,
          vendorOrderId,
          customerId,
          requestType: dto.requestType,
          status: 'REQUESTED',
          reason,
          items: selectedItems as unknown as Prisma.InputJsonValue,
          history: {
            create: {
              fromStatus: null,
              toStatus: 'REQUESTED',
              note: `Customer requested a ${dto.requestType.toLowerCase()}.`,
              changedById: customerId,
              actorRole: 'CUSTOMER',
            },
          },
        },
        include: {
          history: { orderBy: { createdAt: 'asc' } },
          order: { select: { orderNumber: true } },
          vendorOrder: { select: { vendor: { select: { name: true } } } },
        },
      });
      await tx.notification.create({
        data: {
          userId: shipment.vendor.ownerId,
          type: 'RETURN_REQUEST',
          title: `New ${dto.requestType.toLowerCase()} request`,
          message: `A customer requested a ${dto.requestType.toLowerCase()} for order ${shipment.order.orderNumber}.`,
          href: '/vendor/returns',
        },
      });
      const admins = await tx.user.findMany({ where: { role: UserRole.ADMIN, isActive: true }, select: { id: true } });
      if (admins.length) await tx.notification.createMany({
        data: admins.map(admin => ({
          userId: admin.id,
          type: 'RETURN_REQUEST',
          title: 'Customer return or exchange requested',
          message: `A customer submitted a ${dto.requestType.toLowerCase()} request for order ${shipment.order.orderNumber}.`,
          href: '/admin',
        })),
      });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async dispatchCustomerReturn(customerId: string, returnId: string) {
    return this.prisma.$transaction(async tx => {
      const current = await tx.returnRequest.findFirst({
        where: { id: returnId, customerId },
        include: { order: { select: { orderNumber: true } }, vendorOrder: { include: { vendor: { select: { ownerId: true } } } } },
      });
      if (!current) throw new NotFoundException('Return or exchange request not found.');
      if (current.status !== 'APPROVED') throw new ConflictException('Only an approved request can be marked as dispatched.');
      const changed = await tx.returnRequest.updateMany({
        where: { id: returnId, customerId, status: 'APPROVED' },
        data: { status: 'IN_TRANSIT' },
      });
      if (changed.count !== 1) throw new ConflictException('This request changed. Refresh and try again.');
      await tx.returnRequestHistory.create({
        data: {
          returnRequestId: returnId, fromStatus: current.status, toStatus: 'IN_TRANSIT',
          note: 'Customer marked the approved item as dispatched to the seller.',
          changedById: customerId, actorRole: 'CUSTOMER',
        },
      });
      await tx.notification.create({
        data: {
          userId: current.vendorOrder.vendor.ownerId, type: 'RETURN_REQUEST',
          title: 'Returned item is on its way',
          message: `The customer has dispatched the item for order ${current.order.orderNumber}.`,
          href: '/vendor/returns',
        },
      });
      return tx.returnRequest.findUniqueOrThrow({
        where: { id: returnId },
        include: { history: { orderBy: { createdAt: 'asc' } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listVendorReturns(userId: string) {
    const vendor = await this.prisma.vendor.findFirst({
      where: { ownerId: userId, status: VendorStatus.APPROVED },
      select: { id: true },
    });
    if (!vendor) throw new ForbiddenException('An approved seller account is required to view returns and exchanges.');
    return this.prisma.returnRequest.findMany({
      where: { vendorOrder: { is: { vendorId: vendor.id } } },
      orderBy: { requestedAt: 'desc' },
      include: {
        order: { select: { orderNumber: true } },
        vendorOrder: { select: { status: true } },
        history: {
          where: { actorRole: { in: ['CUSTOMER', 'VENDOR'] } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  async updateVendorReturn(userId: string, returnId: string, dto: {
    status: 'APPROVED' | 'REJECTED' | 'RECEIVED';
    response?: string;
  }) {
    const response = dto.response?.trim();
    if (dto.response !== undefined && (!response || response.length < 3 || response.length > 1000)) {
      throw new BadRequestException('Seller response must contain 3–1000 characters.');
    }
    return this.prisma.$transaction(async tx => {
      const current = await tx.returnRequest.findFirst({
        where: { id: returnId, vendorOrder: { is: { vendor: { is: { ownerId: userId, status: VendorStatus.APPROVED } } } } },
        include: { order: { select: { orderNumber: true, customerId: true } }, vendorOrder: { select: { status: true } } },
      });
      if (!current) throw new NotFoundException('Return or exchange request not found for this seller.');
      const allowed = (current.status === 'REQUESTED' && ['APPROVED', 'REJECTED'].includes(dto.status)) ||
        (current.status === 'IN_TRANSIT' && dto.status === 'RECEIVED');
      if (!allowed) throw new ConflictException('This return request cannot make that status transition.');
      const changed = await tx.returnRequest.updateMany({
        where: { id: returnId, status: current.status },
        data: {
          status: dto.status,
          ...(response ? { sellerResponse: response } : {}),
          ...(dto.status === 'REJECTED' || dto.status === 'RECEIVED' ? { processedAt: new Date() } : {}),
        },
      });
      if (changed.count !== 1) throw new ConflictException('This request changed. Refresh and try again.');
      await tx.returnRequestHistory.create({
        data: {
          returnRequestId: returnId, fromStatus: current.status, toStatus: dto.status,
          note: response || `Seller updated the request to ${dto.status.toLowerCase()}.`,
          changedById: userId, actorRole: 'VENDOR',
        },
      });
      await tx.notification.create({
        data: {
          userId: current.order.customerId, type: 'RETURN_REQUEST',
          title: `Return or exchange request ${dto.status.toLowerCase()}`,
          message: `The seller updated your request for order ${current.order.orderNumber} to ${dto.status.toLowerCase()}.`,
          href: '/account/returns',
        },
      });
      const admins = await tx.user.findMany({ where: { role: UserRole.ADMIN, isActive: true }, select: { id: true } });
      if (admins.length) await tx.notification.createMany({
        data: admins.map(admin => ({
          userId: admin.id, type: 'RETURN_REQUEST', title: 'Seller updated a return request',
          message: `A seller updated the return request for order ${current.order.orderNumber} to ${dto.status.toLowerCase()}.`,
          href: '/admin',
        })),
      });
      return tx.returnRequest.findUniqueOrThrow({
        where: { id: returnId }, include: { history: { orderBy: { createdAt: 'asc' } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listAdminReturns(status?: string) {
    if (status && status !== 'ALL' && !['REQUESTED', 'APPROVED', 'REJECTED', 'IN_TRANSIT', 'RECEIVED', 'EXCHANGE_COMPLETED', 'CLOSED'].includes(status)) {
      throw new BadRequestException('Invalid return request status filter.');
    }
    return this.prisma.returnRequest.findMany({
      where: status && status !== 'ALL' ? { status: status as any } : {},
      orderBy: [{ requestedAt: 'desc' }],
      take: 200,
      include: {
        order: {
          select: {
            orderNumber: true,
            customer: { select: { firstName: true, lastName: true, email: true } },
          },
        },
        vendorOrder: { select: { status: true, vendor: { select: { name: true } } } },
        history: { orderBy: { createdAt: 'asc' } },
      },
    });
  }

  async updateAdminReturn(adminId: string, returnId: string, dto: {
    status: 'APPROVED' | 'REJECTED' | 'IN_TRANSIT' | 'RECEIVED' | 'EXCHANGE_COMPLETED' | 'CLOSED';
    note?: string;
  }) {
    const note = dto.note?.trim();
    if (dto.note !== undefined && (!note || note.length < 3 || note.length > 1000)) {
      throw new BadRequestException('Admin note must contain 3–1000 characters.');
    }
    return this.prisma.$transaction(async tx => {
      const current = await tx.returnRequest.findUnique({
        where: { id: returnId },
        include: { order: { select: { orderNumber: true, customerId: true } } },
      });
      if (!current) throw new NotFoundException('Return or exchange request not found.');
      const allowedTransitions: Record<string, string[]> = {
        REQUESTED: ['APPROVED', 'REJECTED'],
        APPROVED: ['IN_TRANSIT', 'RECEIVED'],
        IN_TRANSIT: ['RECEIVED'],
        RECEIVED: current.requestType === 'EXCHANGE' ? ['EXCHANGE_COMPLETED', 'CLOSED'] : ['CLOSED'],
        EXCHANGE_COMPLETED: ['CLOSED'],
        REJECTED: [],
        CLOSED: [],
      };
      if (!allowedTransitions[current.status]?.includes(dto.status)) {
        throw new ConflictException(`Return request cannot transition from ${current.status} to ${dto.status}.`);
      }
      const changed = await tx.returnRequest.updateMany({
        where: { id: returnId, status: current.status },
        data: {
          status: dto.status,
          ...(note ? { resolutionNote: note } : {}),
          ...(['REJECTED', 'RECEIVED', 'EXCHANGE_COMPLETED', 'CLOSED'].includes(dto.status) ? { processedAt: new Date() } : {}),
        },
      });
      if (changed.count !== 1) throw new ConflictException('This request changed. Refresh and try again.');
      await tx.returnRequestHistory.create({
        data: {
          returnRequestId: returnId, fromStatus: current.status, toStatus: dto.status,
          note: note || `Admin updated the request to ${dto.status.toLowerCase()}.`,
          changedById: adminId, actorRole: 'ADMIN',
        },
      });
      await tx.notification.create({
        data: {
          userId: current.order.customerId, type: 'RETURN_REQUEST',
          title: `Return or exchange request ${dto.status.toLowerCase()}`,
          message: `Marketplace support updated your request for order ${current.order.orderNumber} to ${dto.status.toLowerCase()}.`,
          href: '/account/returns',
        },
      });
      return tx.returnRequest.findUniqueOrThrow({
        where: { id: returnId }, include: { history: { orderBy: { createdAt: 'asc' } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async create(customerId: string, idempotencyKey: string, dto: CreateOrderDto) {
    const scopedKey = `${customerId}:${idempotencyKey}`;
    const existing = await this.prisma.order.findUnique({
      where: { idempotencyKey: scopedKey },
      include: orderInclude,
    });
    if (existing) return existing;

    const address = {
      fullName: dto.shippingAddress.fullName.trim(),
      phone: dto.shippingAddress.phone.trim(),
      addressLine1: dto.shippingAddress.addressLine1.trim(),
      addressLine2: dto.shippingAddress.addressLine2?.trim() || null,
      postalCode: dto.shippingAddress.postalCode?.trim() || null,
      deliveryInstructions: dto.shippingAddress.deliveryInstructions?.trim() || null,
      city: dto.shippingAddress.city.trim(),
      state: dto.shippingAddress.state.trim(),
      country: dto.shippingAddress.country.trim(),
    };
    if ([address.fullName, address.phone, address.addressLine1, address.city, address.state, address.country].some(value => !value)) {
      throw new BadRequestException('Complete all delivery address fields before placing the order.');
    }

    try {
      const createdOrder = await this.prisma.$transaction(async tx => {
        const user = await tx.user.findFirst({
          where: { id: customerId, isActive: true },
          select: { id: true },
        });
        if (!user) throw new NotFoundException('Customer account was not found or is inactive.');

        const commissionPolicy = await tx.storeSettings.findUnique({
          where: { id: 'default' },
          select: { platformCommissionPercent: true },
        });
        const commissionRate = commissionPolicy?.platformCommissionPercent == null
          ? Number.NaN
          : Number(commissionPolicy.platformCommissionPercent);
        if (!Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 100) {
          throw new ConflictException('Checkout is temporarily unavailable until the marketplace commission policy is configured.');
        }

        // A saved address is resolved inside the order transaction and must belong to this customer.
        const savedAddress = dto.addressId
          ? await tx.customerAddress.findFirst({ where: { id: dto.addressId, userId: customerId } })
          : null;
        if (dto.addressId && !savedAddress) {
          throw new NotFoundException('The selected delivery address was not found. Choose one of your saved addresses or enter a new address.');
        }
        const shippingAddress = savedAddress ? {
          fullName: savedAddress.fullName.trim(),
          phone: savedAddress.phone.trim(),
          addressLine1: savedAddress.addressLine1.trim(),
          addressLine2: savedAddress.addressLine2?.trim() || null,
          postalCode: savedAddress.postalCode?.trim() || null,
          deliveryInstructions: savedAddress.deliveryInstructions?.trim() || null,
          city: savedAddress.city.trim(),
          state: savedAddress.state.trim(),
          country: savedAddress.country.trim(),
        } : address;

        const cart = await tx.cart.findUnique({
          where: { userId: customerId },
          include: {
            items: {
              include: {
                product: {
                  include: { vendor: { select: { id: true, name: true, ownerId: true, status: true } } },
                },
              },
            },
          },
        });
        if (!cart || cart.items.length === 0) {
          throw new BadRequestException('Your cart is empty. Add products before placing an order.');
        }

        for (const item of cart.items) {
          if (item.product.status !== ProductStatus.ACTIVE || item.product.vendor.status !== VendorStatus.APPROVED || (item.product.publishAt && item.product.publishAt > new Date())) {
            throw new ConflictException(`${item.product.name} is no longer available. Refresh your cart and try again.`);
          }
          if (item.quantity > item.product.stock) {
            throw new ConflictException(`Only ${item.product.stock} unit(s) of ${item.product.name} are currently available.`);
          }
        }

        // Reserve an active flash-sale allocation only when its campaign is live,
        // its sale price is still below the product price, and its own quantity cap
        // can cover this entire cart line. The client never supplies a sale price.
        const flashSaleReservations = new Map<string, { id: string; price: Prisma.Decimal }>();
        const checkoutTime = new Date();
        for (const item of cart.items) {
          const saleItem = await tx.flashSaleItem.findFirst({
            where: {
              productId: item.productId,
              flashSale: { isActive: true, startsAt: { lte: checkoutTime }, endsAt: { gt: checkoutTime } },
            },
            select: { id: true, salePrice: true, quantityLimit: true, soldQuantity: true },
          });
          if (!saleItem || saleItem.salePrice.gte(item.product.price) ||
              saleItem.quantityLimit - saleItem.soldQuantity < item.quantity) continue;
          const sellerPromotionLive = item.product.promotionPrice != null &&
            (!item.product.promotionStartsAt || item.product.promotionStartsAt <= checkoutTime) &&
            (!item.product.promotionEndsAt || item.product.promotionEndsAt > checkoutTime);
          if (sellerPromotionLive && item.product.promotionPrice && item.product.promotionPrice.lte(saleItem.salePrice)) continue;
          const reservedSale = await tx.flashSaleItem.updateMany({
            where: {
              id: saleItem.id,
              soldQuantity: { lte: saleItem.quantityLimit - item.quantity },
              flashSale: { isActive: true, startsAt: { lte: checkoutTime }, endsAt: { gt: checkoutTime } },
            },
            data: { soldQuantity: { increment: item.quantity } },
          });
          if (reservedSale.count === 1) {
            flashSaleReservations.set(item.productId, { id: saleItem.id, price: saleItem.salePrice });
          }
        }

        // Reserve inventory atomically when the order is created, not later when
        // a seller starts processing. This prevents multiple paid orders from
        // being accepted against the same final units.
        const stockReservations = new Map<string, { before: number; after: number; vendorId: string; vendorOwnerId: string; productName: string; quantity: number }>();
        for (const item of cart.items) {
          const reserved = await tx.product.updateMany({
            where: { id: item.productId, status: ProductStatus.ACTIVE, stock: { gte: item.quantity }, OR: [{ publishAt: null }, { publishAt: { lte: checkoutTime } }] },
            data: { stock: { decrement: item.quantity } },
          });
          if (reserved.count !== 1) {
            throw new ConflictException(`${item.product.name} just sold out. Refresh your cart and try again.`);
          }
          stockReservations.set(item.productId, {
            before: item.product.stock,
            after: item.product.stock - item.quantity,
            vendorId: item.product.vendorId,
            vendorOwnerId: item.product.vendor.ownerId,
            productName: item.product.name,
            quantity: item.quantity,
          });
        }

        const vendorGroups = new Map<string, { subtotal: Prisma.Decimal; items: typeof cart.items }>();
        let subtotal = new Prisma.Decimal(0);
        for (const item of cart.items) {
          const sellerPromotionLive = item.product.promotionPrice != null && (!item.product.promotionStartsAt || item.product.promotionStartsAt <= checkoutTime) && (!item.product.promotionEndsAt || item.product.promotionEndsAt > checkoutTime);
          const sellerPromotionPrice = sellerPromotionLive ? item.product.promotionPrice : null;
          const unitPrice = flashSaleReservations.get(item.productId)?.price ?? sellerPromotionPrice ?? item.product.price;
          const lineTotal = unitPrice.mul(item.quantity);
          subtotal = subtotal.add(lineTotal);
          const group = vendorGroups.get(item.product.vendorId) ?? {
            subtotal: new Prisma.Decimal(0),
            items: [],
          };
          group.subtotal = group.subtotal.add(lineTotal);
          group.items.push(item);
          vendorGroups.set(item.product.vendorId, group);
        }

        const shippingDestination = {
          country: { equals: shippingAddress.country, mode: 'insensitive' as const },
          state: { equals: normalizeShippingState(shippingAddress.country, shippingAddress.state), mode: 'insensitive' as const },
          isActive: true,
          currency: 'NGN',
        };
        // A city-specific rate takes precedence; otherwise use the state-wide rate.
        const shippingRate = await tx.shippingRate.findFirst({
          where: { ...shippingDestination, city: { equals: shippingAddress.city, mode: 'insensitive' } },
          orderBy: { fee: 'asc' },
        }) ?? await tx.shippingRate.findFirst({
          where: { ...shippingDestination, city: null },
          orderBy: { fee: 'asc' },
        });
        if (!shippingRate) {
          throw new BadRequestException('Delivery is not yet available for this destination. Please choose another address or contact marketplace support.');
        }

        const paymentMethod = dto.paymentMethod ?? PaymentMethod.PAYSTACK;
        const couponCode = typeof dto.couponCode === 'string' ? dto.couponCode.trim().toUpperCase() : '';
        let couponDiscount = new Prisma.Decimal(0);
        let reservedCoupon: { id: string; code: string } | null = null;
        if (couponCode) {
          if ((dto.redeemPoints ?? 0) > 0) throw new BadRequestException('Coupon codes and loyalty point redemption cannot be combined on the same order.');
          const couponResult = await this.coupons.reserveForOrder(tx, customerId, couponCode, subtotal);
          couponDiscount = couponResult.discountAmount;
          reservedCoupon = { id: couponResult.coupon.id, code: couponResult.coupon.code };
        }
        if (paymentMethod === PaymentMethod.PAYSTACK && couponDiscount.gt(0) && subtotal.add(shippingRate.fee).sub(couponDiscount).lt(100)) {
          throw new BadRequestException('This coupon would reduce the Paystack payment below its minimum amount. Choose another payment method or a smaller discount.');
        }
        const redeemRequested = dto.redeemPoints ?? 0;
        if (!Number.isSafeInteger(redeemRequested) || redeemRequested < 0 || redeemRequested > 1000000) {
          throw new BadRequestException('Choose a valid whole number of loyalty points to redeem.');
        }
        let pointsRedeemed = 0;
        let rewardDiscount = new Prisma.Decimal(0);
        if (redeemRequested > 0) {
          const program = await tx.rewardProgram.findUnique({ where: { id: 'default' } });
          if (!program?.isActive || !program.redemptionEnabled || program.pointsPerNaira < 1) {
            throw new BadRequestException('Loyalty points redemption is not currently available.');
          }
          if (shippingAddress.country.toLowerCase() !== 'nigeria') {
            throw new BadRequestException('Loyalty points can currently be redeemed on Nigerian naira orders only.');
          }
          if (redeemRequested < program.minimumRedemptionPoints) {
            throw new BadRequestException('Redeem at least ' + program.minimumRedemptionPoints.toLocaleString() + ' points.');
          }
          const balance = await tx.rewardLedgerEntry.aggregate({ where: { userId: customerId }, _sum: { pointsDelta: true } });
          const availablePoints = balance._sum.pointsDelta ?? 0;
          if (redeemRequested > availablePoints) {
            throw new BadRequestException('You do not have enough loyalty points for this redemption.');
          }
          const policyDiscountCap = subtotal.mul(program.maximumRedemptionPercent).div(100).toDecimalPlaces(0, Prisma.Decimal.ROUND_DOWN);
          const paymentMinimumCap = subtotal.add(shippingRate.fee).sub(100);
          const maxDiscount = paymentMethod === PaymentMethod.PAYSTACK && paymentMinimumCap.lt(policyDiscountCap)
            ? paymentMinimumCap.toDecimalPlaces(0, Prisma.Decimal.ROUND_DOWN)
            : policyDiscountCap;
          const maxPoints = Math.floor(Number(maxDiscount) * program.pointsPerNaira);
          pointsRedeemed = Math.min(redeemRequested, maxPoints);
          pointsRedeemed -= pointsRedeemed % program.pointsPerNaira;
          if (pointsRedeemed < program.minimumRedemptionPoints) {
            throw new BadRequestException('This order does not qualify for the minimum points redemption.');
          }
          rewardDiscount = new Prisma.Decimal(Math.floor(pointsRedeemed / program.pointsPerNaira));
          if (rewardDiscount.gte(subtotal)) {
            throw new BadRequestException('Loyalty redemption cannot reduce the items subtotal to zero.');
          }
        }

        if (paymentMethod === PaymentMethod.BANK_TRANSFER) {
          const bank = await tx.storeSettings.findUnique({ where: { id: 'default' }, select: { bankName: true, bankAccountName: true, bankAccountNumber: true } });
          if (!bank?.bankName || !bank.bankAccountName || !bank.bankAccountNumber) {
            throw new BadRequestException('Bank transfer is temporarily unavailable. Please choose another payment method.');
          }
        }

        const destinationCountry = String(shippingAddress.country ?? '').trim();
        const destinationState = normalizeShippingState(destinationCountry, shippingAddress.state);
        const taxRules = tx.taxRule?.findMany
          ? await tx.taxRule.findMany({
            where: { isActive: true, country: { equals: destinationCountry, mode: 'insensitive' } },
            orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
          })
          : [];
        const applicableRule = taxRules.find(rule => !!rule.state && rule.state.toLowerCase() === String(destinationState ?? '').toLowerCase()) ??
          taxRules.find(rule => !rule.state);
        const taxableBase = subtotal.sub(rewardDiscount).sub(couponDiscount);
        const taxBase = taxableBase.add(applicableRule?.appliesToShipping ? shippingRate.fee : 0);
        const taxAmount = applicableRule
          ? taxBase.mul(applicableRule.ratePercent).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
          : new Prisma.Decimal(0);
        const orderTotal = subtotal.add(shippingRate.fee).add(taxAmount).sub(rewardDiscount).sub(couponDiscount);
        if (paymentMethod === PaymentMethod.PAYSTACK && orderTotal.lt(100)) {
          throw new BadRequestException('The total payable amount is below Paystack minimum. Choose another payment method.');
        }

        const order = await tx.order.create({
          data: {
            orderNumber: `NXM-${Date.now()}-${randomBytes(3).toString('hex').toUpperCase()}`,
            customerId,
            status: OrderStatus.PENDING,
            paymentMethod,
            subtotal,
            deliveryFee: shippingRate.fee,
            taxAmount,
            taxBreakdown: (applicableRule ? [{ ruleId: applicableRule.id, name: applicableRule.name, ratePercent: applicableRule.ratePercent.toString(), amount: taxAmount.toString(), appliesToShipping: applicableRule.appliesToShipping }] : []) as Prisma.InputJsonValue,
            rewardDiscount,
            couponId: reservedCoupon?.id ?? null,
            couponCode: reservedCoupon?.code ?? null,
            couponDiscount,
            pointsRedeemed,
            total: orderTotal,
            currency: 'NGN',
            shippingAddress: shippingAddress as Prisma.InputJsonValue,
            idempotencyKey: scopedKey,
          },
          select: { id: true },
        });

        await tx.payment.create({
          data: {
            orderId: order.id,
            provider: paymentMethod,
            status: PaymentStatus.PENDING,
            amount: orderTotal,
            currency: 'NGN',
            idempotencyKey: `checkout:${scopedKey}`,
          },
        });
        if (reservedCoupon) {
          await tx.couponRedemption.create({ data: {
            couponId: reservedCoupon.id,
            userId: customerId,
            orderId: order.id,
            discountAmount: couponDiscount,
          } });
        }
        if (pointsRedeemed > 0) {
          await tx.rewardLedgerEntry.create({
            data: {
              userId: customerId,
              pointsDelta: -pointsRedeemed,
              entryType: 'CHECKOUT_REDEMPTION',
              sourceOrderId: order.id,
              sourceKey: 'order:' + order.id + ':redeem',
              description: 'Redeemed ' + pointsRedeemed.toLocaleString() + ' loyalty points on order ' + order.id + '.',
            },
          });
        }
        await tx.inventoryStockMovement.createMany({
          data: Array.from(stockReservations.entries()).map(([productId, stock]) => ({
            productId,
            vendorId: stock.vendorId,
            orderId: order.id,
            movementType: 'STOCK_RESERVED',
            quantityDelta: -stock.quantity,
            stockBefore: stock.before,
            stockAfter: stock.after,
            actorId: customerId,
            actorRole: 'CUSTOMER',
            reason: 'Inventory reserved during checkout.',
            sourceKey: `order-reservation:${order.id}:${productId}`,
          })),
        });
        for (const [productId, stock] of stockReservations) {
          if (stock.before > 5 && stock.after <= 5) {
            await tx.notification.create({
              data: {
                userId: stock.vendorOwnerId,
                type: 'LOW_STOCK',
                title: stock.after === 0 ? 'Product is out of stock' : 'Product stock is running low',
                message: `${stock.productName} has ${stock.after} unit(s) remaining after a customer order. Replenish your inventory to avoid missed orders.`,
                href: '/vendor/products',
              },
            });
          }
        }

        for (const [vendorId, group] of vendorGroups) {
          const vendorOrder = await tx.vendorOrder.create({
            data: {
              orderId: order.id,
              vendorId,
              subtotal: group.subtotal,
            },
            select: { id: true },
          });
          await tx.orderItem.createMany({
            data: group.items.map(item => ({
              orderId: order.id,
              vendorOrderId: vendorOrder.id,
              vendorId,
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: flashSaleReservations.get(item.productId)?.price ?? ((item.product.promotionPrice != null && (!item.product.promotionStartsAt || item.product.promotionStartsAt <= checkoutTime) && (!item.product.promotionEndsAt || item.product.promotionEndsAt > checkoutTime)) ? item.product.promotionPrice : item.product.price),
              lineTotal: (flashSaleReservations.get(item.productId)?.price ?? ((item.product.promotionPrice != null && (!item.product.promotionStartsAt || item.product.promotionStartsAt <= checkoutTime) && (!item.product.promotionEndsAt || item.product.promotionEndsAt > checkoutTime)) ? item.product.promotionPrice : item.product.price)).mul(item.quantity),
              flashSaleItemId: flashSaleReservations.get(item.productId)?.id ?? null,
            })),
          });
        }

        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
        return tx.order.findUniqueOrThrow({
          where: { id: order.id },
          include: orderInclude,
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 20000 });
      if (this.webhooks) {
        try {
          await this.webhooks.publishEvent('order.created', { orderId: createdOrder.id, orderNumber: createdOrder.orderNumber, status: createdOrder.status, total: createdOrder.total.toString(), currency: createdOrder.currency, createdAt: createdOrder.createdAt.toISOString() });
        } catch {
          // The order is already committed; a webhook queue outage must not turn checkout into a false failure.
        }
      }
      return createdOrder;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const retry = await this.prisma.order.findUnique({
          where: { idempotencyKey: scopedKey },
          include: orderInclude,
        });
        if (retry) return retry;
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Stock or cart details changed while placing your order. Refresh your cart and try again.');
      }
      throw error;
    }
  }

  async listForVendor(userId: string) {
    const vendor = await this.prisma.vendor.findFirst({ where: { ownerId: userId, status: VendorStatus.APPROVED }, select: { id: true } });
    if (!vendor) throw new NotFoundException('An approved seller account is required to view fulfilment orders.');
    const items = await this.prisma.vendorOrder.findMany({
      where: { vendorId: vendor.id }, orderBy: { createdAt: 'desc' }, take: 100,
      include: {
        order: { select: { id: true, orderNumber: true, status: true, createdAt: true, shippingAddress: true, payment: { select: { id: true, status: true, provider: true, amount: true, currency: true, providerRef: true } }, customer: { select: { firstName: true, lastName: true } } } },
        items: { include: { product: { select: { id: true, name: true, images: true } } } },
        statusHistory: { orderBy: { createdAt: 'asc' } },
      },
    });
    // Disclose delivery details only for paid orders or active COD fulfilment.
    // Cancelled COD orders must not continue exposing customer identity/location.
    const now = Date.now();
    const safeItems = items.map(item => {
      const paymentVerified = item.order.payment?.status === PaymentStatus.SUCCESS || (
        item.order.payment?.provider === PaymentMethod.CASH_ON_DELIVERY &&
        item.order.payment?.status === PaymentStatus.PENDING &&
        item.status !== VendorOrderStatus.CANCELLED &&
        item.order.status !== OrderStatus.CANCELLED &&
        item.order.status !== OrderStatus.REFUNDED
      );
      const statusHistory = Array.isArray(item.statusHistory) ? item.statusHistory : [];
      const currentStatusEvent = [...statusHistory].reverse().find(event => event.toStatus === item.status);
      const currentStatusSince = currentStatusEvent?.createdAt ?? item.createdAt;
      return {
        ...item,
        currentStatusSince,
        statusAgeHours: Number(Math.max(0, (now - new Date(currentStatusSince).getTime()) / 3600000).toFixed(1)),
        order: {
          ...item.order,
          shippingAddress: paymentVerified ? item.order.shippingAddress : null,
          customer: paymentVerified ? item.order.customer : null,
        },
      };
    });
    return { items: safeItems, total: safeItems.length };
  }

  async updateVendorStatus(
    userId: string,
    vendorOrderId: string,
    nextStatus: VendorOrderStatus,
    shipment?: { carrierName?: string; trackingNumber?: string; trackingUrl?: string; estimatedDeliveryAt?: string },
  ) {
    const hasShipmentDetails = Boolean(shipment?.carrierName?.trim() || shipment?.trackingNumber?.trim() || shipment?.trackingUrl?.trim() || shipment?.estimatedDeliveryAt);
    if (nextStatus !== VendorOrderStatus.SHIPPED && hasShipmentDetails) {
      throw new BadRequestException('Shipment details can only be supplied when marking an order as shipped.');
    }
    const carrierName = shipment?.carrierName?.trim() || null;
    const trackingNumber = shipment?.trackingNumber?.trim() || null;
    const trackingUrl = shipment?.trackingUrl?.trim() || null;
    if (trackingUrl && !/^https:\/\//i.test(trackingUrl)) {
      throw new BadRequestException('Tracking links must use HTTPS.');
    }
    const estimatedDeliveryAt = shipment?.estimatedDeliveryAt ? new Date(shipment.estimatedDeliveryAt) : null;
    if (estimatedDeliveryAt && Number.isNaN(estimatedDeliveryAt.getTime())) {
      throw new BadRequestException('Estimated delivery date is invalid.');
    }
    const vendor = await this.prisma.vendor.findFirst({ where: { ownerId: userId, status: VendorStatus.APPROVED }, select: { id: true } });
    if (!vendor) throw new NotFoundException('An approved seller account is required to manage fulfilment.');
    try {
      const updatedVendorOrder = await this.prisma.$transaction(async tx => {
      // Revalidate approval inside the same serializable transaction as the
      // fulfilment write so a concurrent suspension immediately blocks seller actions.
      const activeVendor = await tx.vendor.findFirst({
        where: { id: vendor.id, ownerId: userId, status: VendorStatus.APPROVED },
        select: { id: true },
      });
      if (!activeVendor) throw new ForbiddenException('Your seller account is no longer approved to manage fulfilment.');
      const current = await tx.vendorOrder.findFirst({ where: { id: vendorOrderId, vendorId: vendor.id }, select: { id: true, orderId: true, status: true, items: { select: { productId: true, quantity: true } }, order: { select: { id: true, orderNumber: true, customerId: true, status: true, payment: { select: { status: true, provider: true } } } } } });
      if (!current) throw new NotFoundException('Seller fulfilment order not found.');
      if (current.order.status === OrderStatus.CANCELLED || current.order.status === OrderStatus.REFUNDED) {
        throw new ConflictException('Cancelled or refunded orders cannot continue seller fulfilment.');
      }
      const cashOnDelivery = current.order.payment?.provider === PaymentMethod.CASH_ON_DELIVERY && current.order.payment?.status === PaymentStatus.PENDING;
      if (current.order.payment?.status !== PaymentStatus.SUCCESS && !cashOnDelivery) {
        throw new ConflictException('This order is awaiting confirmed payment. Seller fulfilment can begin after payment is verified.');
      }
      const allowed: Record<VendorOrderStatus, VendorOrderStatus[]> = {
        PENDING: [VendorOrderStatus.PROCESSING],
        PROCESSING: [VendorOrderStatus.SHIPPED],
        SHIPPED: [VendorOrderStatus.DELIVERED],
        DELIVERED: [],
        CANCELLED: [],
      };
      if (!allowed[current.status].includes(nextStatus)) throw new ConflictException(`Cannot change fulfilment from ${current.status} to ${nextStatus}.`);
      // Inventory was reserved transactionally at checkout; fulfilment changes do not decrement it again.
      const changed = await tx.vendorOrder.updateMany({
        where: {
          id: current.id,
          vendorId: vendor.id,
          status: current.status,
          vendor: { is: { ownerId: userId, status: VendorStatus.APPROVED } },
          order: { is: { status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] } } },
        },
        data: {
          status: nextStatus,
          ...(nextStatus === VendorOrderStatus.SHIPPED ? {
            carrierName,
            trackingNumber,
            trackingUrl,
            estimatedDeliveryAt,
            shippedAt: new Date(),
          } : {}),
          ...(nextStatus === VendorOrderStatus.DELIVERED ? { deliveredAt: new Date() } : {}),
        },
      });
      if (changed.count !== 1) throw new ConflictException('This fulfilment status changed. Refresh and try again.');
      await tx.vendorOrderStatusHistory.create({
        data: {
          vendorOrderId: current.id,
          fromStatus: current.status,
          toStatus: nextStatus,
          actorRole: 'VENDOR',
          changedById: userId,
          ...(nextStatus === VendorOrderStatus.SHIPPED && hasShipmentDetails ? {
            note: [
              carrierName ? `Carrier: ${carrierName}` : null,
              trackingNumber ? 'Tracking reference provided.' : null,
              estimatedDeliveryAt ? `Estimated delivery: ${estimatedDeliveryAt.toISOString().slice(0, 10)}` : null,
            ].filter(Boolean).join(' '),
          } : {}),
        },
      });
      const groups = await tx.vendorOrder.findMany({ where: { orderId: current.orderId }, select: { status: true } });
      const statuses = groups.map(group => group.status);
      const parentStatus = statuses.every(status => status === VendorOrderStatus.DELIVERED)
        ? OrderStatus.DELIVERED
        : statuses.some(status => status === VendorOrderStatus.SHIPPED || status === VendorOrderStatus.DELIVERED)
          ? OrderStatus.SHIPPED
          : statuses.some(status => status === VendorOrderStatus.PROCESSING)
            ? OrderStatus.PROCESSING : OrderStatus.PENDING;
      const parentChanged = await tx.order.updateMany({
        where: {
          id: current.orderId,
          status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] },
        },
        data: { status: parentStatus },
      });
      if (parentChanged.count !== 1) {
        throw new ConflictException('This order was cancelled or refunded before the fulfilment update could be saved.');
      }
      const notificationCopy: Record<VendorOrderStatus, { title: string; message: string }> = {
        PENDING: { title: 'Order received', message: 'Your order is awaiting seller processing.' },
        PROCESSING: { title: 'Your order is being prepared', message: 'A seller has started preparing your order.' },
        SHIPPED: { title: 'Your order has shipped', message: 'A seller has marked your order as shipped.' },
        DELIVERED: { title: 'Your order was delivered', message: 'A seller has marked your order as delivered.' },
        CANCELLED: { title: 'Order update', message: 'A seller has updated your order.' },
      };
      const copy = notificationCopy[nextStatus];
      await tx.notification.create({
        data: {
          userId: current.order.customerId,
          type: 'ORDER_STATUS',
          title: copy.title,
          message: `${copy.message} Order ${current.order.orderNumber}.${nextStatus === VendorOrderStatus.SHIPPED && (carrierName || trackingNumber || estimatedDeliveryAt) ? ` ${[carrierName ? `Carrier: ${carrierName}` : null, trackingNumber ? `Tracking number: ${trackingNumber}` : null, estimatedDeliveryAt ? `Estimated delivery: ${estimatedDeliveryAt.toLocaleDateString('en-NG')}` : null].filter(Boolean).join('. ')}.` : ''}`,
          href: `/orders/${current.order.id}`,
        },
      });
      return tx.vendorOrder.findUniqueOrThrow({ where: { id: current.id }, include: { vendor: { select: { id: true, name: true } }, order: { select: { id: true, orderNumber: true, status: true } }, items: { include: { product: { select: { id: true, name: true, images: true } } } } } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      try {
        await this.webhooks.publishEvent('order.fulfilment.updated', {
          orderId: updatedVendorOrder.order.id, orderNumber: updatedVendorOrder.order.orderNumber,
          vendorOrderId: updatedVendorOrder.id, vendorId: updatedVendorOrder.vendor.id,
          vendorName: updatedVendorOrder.vendor.name, vendorOrderStatus: updatedVendorOrder.status,
          orderStatus: updatedVendorOrder.order.status, carrierName: updatedVendorOrder.carrierName,
          trackingNumber: updatedVendorOrder.trackingNumber, trackingUrl: updatedVendorOrder.trackingUrl,
          estimatedDeliveryAt: updatedVendorOrder.estimatedDeliveryAt?.toISOString() ?? null,
          updatedAt: updatedVendorOrder.updatedAt.toISOString(),
        });
      } catch { /* Keep committed fulfilment changes successful if webhook queuing fails. */ }
      return updatedVendorOrder;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Another fulfilment update was saved at the same time. Refresh and try again.');
      }
      throw error;
    }
  }

  async cancelPendingOrder(customerId: string, orderId: string) {
    const cancelledOrder = await this.prisma.$transaction(async tx => {
      const order = await tx.order.findFirst({
        where: { id: orderId, customerId },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          pointsRedeemed: true,
          couponId: true,
          payment: { select: { status: true, provider: true, providerRef: true, transferReference: true } },
          vendorOrders: { select: { id: true, status: true, items: { select: { productId: true, quantity: true, flashSaleItemId: true } } } },
        },
      });
      if (!order) throw new NotFoundException('Order not found.');
      if (order.status !== OrderStatus.PENDING) {
        throw new ConflictException('Only orders that have not entered fulfilment can be cancelled.');
      }
      const manualUnpaid = order.payment?.status === PaymentStatus.PENDING &&
        (order.payment.provider === PaymentMethod.CASH_ON_DELIVERY ||
          (order.payment.provider === PaymentMethod.BANK_TRANSFER && !order.payment.transferReference) ||
          (order.payment.provider === PaymentMethod.PAYSTACK && !order.payment.providerRef));
      if (order.payment && !manualUnpaid) {
        throw new ConflictException('This order has a payment record that must be reconciled before cancellation. Contact marketplace support for help.');
      }
      if (order.vendorOrders.length === 0 || order.vendorOrders.some(group => group.status !== VendorOrderStatus.PENDING)) {
        throw new ConflictException('A seller has started processing this order. Contact marketplace support for assistance.');
      }

      const changed = await tx.order.updateMany({
        where: { id: order.id, customerId, status: OrderStatus.PENDING, ...(manualUnpaid ? { payment: { is: { status: PaymentStatus.PENDING, provider: order.payment!.provider, ...(order.payment!.provider === PaymentMethod.PAYSTACK ? { providerRef: null } : order.payment!.provider === PaymentMethod.BANK_TRANSFER ? { transferReference: null } : {}) } } } : { payment: { is: null } }) },
        data: { status: OrderStatus.CANCELLED },
      });
      if (changed.count !== 1) {
        throw new ConflictException('This order changed while cancellation was being requested. Refresh and try again.');
      }
      const vendorChanges = await tx.vendorOrder.updateMany({
        where: { orderId: order.id, status: VendorOrderStatus.PENDING },
        data: { status: VendorOrderStatus.CANCELLED },
      });
      if (vendorChanges.count !== order.vendorOrders.length) {
        throw new ConflictException('Seller fulfilment changed while cancellation was being requested. Refresh and try again.');
      }
      if (order.couponId) {
        await tx.couponRedemption.updateMany({ where: { orderId: order.id, couponId: order.couponId, status: 'APPLIED' }, data: { status: 'RELEASED' } });
        await tx.coupon.updateMany({ where: { id: order.couponId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
      }
      if (order.pointsRedeemed > 0) {
        await tx.rewardLedgerEntry.createMany({
          data: [{
            userId: customerId,
            pointsDelta: order.pointsRedeemed,
            entryType: 'CHECKOUT_REDEMPTION_REVERSAL',
            sourceOrderId: order.id,
            sourceKey: 'order:' + order.id + ':redeem-reversal',
            description: 'Returned ' + order.pointsRedeemed.toLocaleString() + ' loyalty points after order cancellation.',
          }],
          skipDuplicates: true,
        });
      }
      // Release the stock reservation for every line in this unpaid cancelled order.
      for (const vendorOrder of order.vendorOrders) {
        for (const item of vendorOrder.items) {
          const released = await tx.product.update({
            where: { id: item.productId },
            data: { stock: { increment: item.quantity } },
            select: { stock: true, vendorId: true, name: true },
          });
          await tx.inventoryStockMovement.create({
            data: {
              productId: item.productId,
              vendorId: released.vendorId,
              orderId: order.id,
              movementType: 'RESERVATION_RELEASED',
              quantityDelta: item.quantity,
              stockBefore: released.stock - item.quantity,
              stockAfter: released.stock,
              actorId: customerId,
              actorRole: 'CUSTOMER',
              reason: 'Inventory reservation released after unpaid order cancellation.',
              sourceKey: `order-release:${order.id}:${item.productId}`,
            },
          });
            if (released.stock - item.quantity <= 0 && released.stock > 0) {
              await notifyBackInStockSubscribers(tx, item.productId);
            }
          if (item.flashSaleItemId) {
            await tx.flashSaleItem.updateMany({
              where: { id: item.flashSaleItemId, soldQuantity: { gte: item.quantity } },
              data: { soldQuantity: { decrement: item.quantity } },
            });
          }
        }
      }
      await tx.notification.create({
        data: {
          userId: customerId,
          type: 'ORDER_CANCELLED',
          title: 'Order cancelled',
          message: `Your unpaid order ${order.orderNumber} was cancelled successfully.`,
          href: `/orders/${order.id}`,
        },
      });
      return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    try {
      await this.webhooks.publishEvent('order.cancelled', {
        orderId: cancelledOrder.id, orderNumber: cancelledOrder.orderNumber,
        status: cancelledOrder.status, cancelledAt: cancelledOrder.updatedAt.toISOString(),
      });
    } catch { /* A webhook queue outage must not undo a committed cancellation. */ }
    return cancelledOrder;
  }

  async getAdminFulfilmentMonitoring(statusInput?: string, limitInput?: string) {
    const status = statusInput?.trim().toUpperCase() || 'ALL';
    const allowedStatuses = [VendorOrderStatus.PENDING, VendorOrderStatus.PROCESSING, VendorOrderStatus.SHIPPED];
    if (status !== 'ALL' && !allowedStatuses.includes(status as (typeof allowedStatuses)[number])) {
      throw new BadRequestException('Fulfilment monitoring supports PENDING, PROCESSING, SHIPPED, or ALL.');
    }
    const limit = Number.parseInt(limitInput || '50', 10);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Limit must be between 1 and 100.');
    }
    const where: Prisma.VendorOrderWhereInput = {
      status: status === 'ALL' ? { in: allowedStatuses } : status as VendorOrderStatus,
      order: {
        is: {
          status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] },
          OR: [
            { payment: { is: { status: PaymentStatus.SUCCESS } } },
            { payment: { is: { status: PaymentStatus.PENDING, provider: PaymentMethod.CASH_ON_DELIVERY } } },
          ],
        },
      },
    };
    const [rows, grouped] = await Promise.all([
      this.prisma.vendorOrder.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: limit,
        select: {
          id: true, status: true, createdAt: true, subtotal: true,
          carrierName: true, trackingNumber: true, trackingUrl: true,
          estimatedDeliveryAt: true, shippedAt: true, deliveredAt: true,
          vendor: { select: { id: true, name: true } },
          order: { select: { id: true, orderNumber: true, createdAt: true, payment: { select: { status: true, provider: true } } } },
          items: { select: { quantity: true, product: { select: { name: true } } } },
          statusHistory: { orderBy: { createdAt: 'desc' }, take: 1, select: { toStatus: true, createdAt: true } },
        },
      }),
      this.prisma.vendorOrder.groupBy({ by: ['status'], where, _count: { _all: true } }),
    ]);
    const now = Date.now();
    const items = rows.map(row => {
      const lastEvent = row.statusHistory[0];
      const currentStatusSince = lastEvent?.toStatus === row.status ? lastEvent.createdAt : row.createdAt;
      return {
        ...row,
        currentStatusSince,
        statusAgeHours: Number(Math.max(0, (now - new Date(currentStatusSince).getTime()) / 3600000).toFixed(1)),
      };
    });
    const statusCounts = Object.fromEntries(allowedStatuses.map(value => [
      value,
      grouped.find(group => group.status === value)?._count._all ?? 0,
    ]));
    return { items, total: grouped.reduce((sum, group) => sum + group._count._all, 0), statusCounts, limit };
  }

  async listForAdmin(filters: { status?: string; paymentStatus?: string; from?: string; to?: string; query?: string; page?: string; limit?: string } = {}) {
    const status = filters.status?.trim();
    const query = filters.query?.trim().slice(0, 120);
    const page = Number.parseInt(filters.page || '1', 10);
    const limit = Number.parseInt(filters.limit || '25', 10);
    if (!Number.isSafeInteger(page) || page < 1) throw new BadRequestException('Page must be a positive integer.');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new BadRequestException('Limit must be between 1 and 100.');

    const paymentStatus = filters.paymentStatus?.trim().toUpperCase();
    if (paymentStatus && paymentStatus !== 'ALL' && !Object.values(PaymentStatus).includes(paymentStatus as PaymentStatus)) {
      throw new BadRequestException('Invalid payment status filter.');
    }
    const parseDate = (value: string | undefined, label: string) => {
      if (!value) return undefined;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException(`Invalid ${label} date. Use YYYY-MM-DD.`);
      const parsed = new Date(`${value}T00:00:00.000Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
        throw new BadRequestException(`Invalid ${label} date. Use a real calendar date.`);
      }
      return parsed;
    };
    const fromDate = parseDate(filters.from, 'start');
    const toDate = parseDate(filters.to, 'end');
    if (fromDate && toDate && fromDate > toDate) throw new BadRequestException('Start date cannot be after end date.');

    const where: Prisma.OrderWhereInput = {};
    if (paymentStatus && paymentStatus !== 'ALL') where.payment = { is: { status: paymentStatus as PaymentStatus } };
    if (fromDate || toDate) {
      where.createdAt = {
        ...(fromDate ? { gte: fromDate } : {}),
        ...(toDate ? { lt: new Date(toDate.getTime() + 24 * 60 * 60 * 1000) } : {}),
      };
    }
    if (status && status !== 'ALL') {
      if (!Object.values(OrderStatus).includes(status as OrderStatus)) throw new BadRequestException('Invalid order status filter.');
      where.status = status as OrderStatus;
    }
    if (query) {
      where.AND = [{
        OR: [
          { orderNumber: { contains: query, mode: 'insensitive' } },
          { customer: { is: { OR: [
            { firstName: { contains: query, mode: 'insensitive' } },
            { lastName: { contains: query, mode: 'insensitive' } },
            { email: { contains: query, mode: 'insensitive' } },
          ] } } },
          { payment: { is: { provider: { contains: query, mode: 'insensitive' } } } },
          ...(Object.values(PaymentStatus).includes(query.toUpperCase() as PaymentStatus)
            ? [{ payment: { is: { status: query.toUpperCase() as PaymentStatus } } }]
            : []),
          { vendorOrders: { some: { vendor: { name: { contains: query, mode: 'insensitive' } } } } },
          { vendorOrders: { some: { items: { some: { product: { name: { contains: query, mode: 'insensitive' } } } } } } },
          ...(['fullName','phone','addressLine1','addressLine2','city','state','country','postalCode'] as const)
            .map(field => ({ shippingAddress: { path: [field], string_contains: query } } as Prisma.OrderWhereInput)),
        ],
      }];
    }
    const skip = (page - 1) * limit;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: limit, include: {
        customer: { select: { firstName: true, lastName: true, email: true } },
        payment: { select: { id: true, status: true, provider: true, amount: true, currency: true, verifiedAt: true, attempts: { select: { id: true, providerRef: true, providerChannel: true, status: true, amount: true, currency: true, verifiedAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } } } },
        vendorOrders: { orderBy: { createdAt: 'asc' }, include: { vendor: { select: { id: true, name: true } }, items: { include: { product: { select: { id: true, name: true } } } }, statusHistory: { orderBy: { createdAt: 'asc' } } } },
        operationalCases: { orderBy: { createdAt: 'desc' }, include: { history: { orderBy: { createdAt: 'asc' } } } },
      } }),
      this.prisma.order.count({ where }),
    ]);
    return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
  }


  // Read-only audit of orders created after inventory movement auditing was deployed.
  // Historical orders are intentionally excluded because their stock history cannot
  // be reconstructed safely from current inventory values.
  async getAdminInventoryReconciliation(pageInput?: string, limitInput?: string) {
    const page = Number.parseInt(pageInput || '1', 10);
    const limit = Number.parseInt(limitInput || '25', 10);
    if (!Number.isSafeInteger(page) || page < 1) throw new BadRequestException('Page must be a positive integer.');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new BadRequestException('Limit must be between 1 and 100.');

    const auditedFrom = new Date('2026-12-21T10:00:00.000Z');
    const where: Prisma.OrderWhereInput = { createdAt: { gte: auditedFrom } };
    const [orders, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          createdAt: true,
          items: {
            select: {
              productId: true,
              quantity: true,
              product: { select: { name: true } },
              vendor: { select: { name: true } },
            },
          },
        },
      }),
      this.prisma.order.count({ where }),
    ]);

    const orderIds = orders.map(order => order.id);
    const movements = orderIds.length
      ? await this.prisma.inventoryStockMovement.findMany({
          where: { orderId: { in: orderIds }, movementType: 'STOCK_RESERVED' },
          select: { orderId: true, productId: true, quantityDelta: true },
        })
      : [];

    const movementByOrderProduct = new Map<string, { count: number; reservedQuantity: number }>();
    for (const movement of movements) {
      const key = `${movement.orderId}:${movement.productId}`;
      const current = movementByOrderProduct.get(key) ?? { count: 0, reservedQuantity: 0 };
      current.count += 1;
      // Reservation deltas are negative. Preserve the sign so an incorrectly
      // positive movement is reported instead of silently treated as valid.
      current.reservedQuantity -= movement.quantityDelta;
      movementByOrderProduct.set(key, current);
    }

    const expectedByOrderProduct = new Map<string, {
      order: typeof orders[number];
      productId: string;
      quantity: number;
      productName: string;
      vendorName: string;
    }>();
    for (const order of orders) {
      for (const item of order.items) {
        const key = `${order.id}:${item.productId}`;
        const current = expectedByOrderProduct.get(key);
        if (current) {
          current.quantity += item.quantity;
        } else {
          expectedByOrderProduct.set(key, {
            order,
            productId: item.productId,
            quantity: item.quantity,
            productName: item.product?.name || 'Deleted product',
            vendorName: item.vendor?.name || 'Unknown seller',
          });
        }
      }
    }

    const discrepancies: Array<{
      orderId: string;
      orderNumber: string;
      orderStatus: OrderStatus;
      orderCreatedAt: Date;
      productId: string;
      productName: string;
      vendorName: string;
      orderedQuantity: number;
      recordedQuantity: number;
      movementCount: number;
      issue: string;
    }> = [];

    for (const [key, expected] of expectedByOrderProduct) {
      const movement = movementByOrderProduct.get(key) ?? { count: 0, reservedQuantity: 0 };
      const base = {
        orderId: expected.order.id,
        orderNumber: expected.order.orderNumber,
        orderStatus: expected.order.status,
        orderCreatedAt: expected.order.createdAt,
        productId: expected.productId,
        productName: expected.productName,
        vendorName: expected.vendorName,
        orderedQuantity: expected.quantity,
        recordedQuantity: movement.reservedQuantity,
        movementCount: movement.count,
      };
      if (movement.count === 0) {
        discrepancies.push({ ...base, issue: 'MISSING_STOCK_RESERVATION_MOVEMENT' });
        continue;
      }
      if (movement.count > 1) {
        discrepancies.push({ ...base, issue: 'DUPLICATE_STOCK_RESERVATION_MOVEMENTS' });
      }
      if (movement.reservedQuantity !== expected.quantity) {
        discrepancies.push({ ...base, issue: 'STOCK_RESERVATION_QUANTITY_MISMATCH' });
      }
    }

    return {
      auditedFrom,
      historicalOrdersExcludedBefore: auditedFrom,
      readOnly: true,
      totalOrders: total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
      checkedOrders: orders.length,
      checkedOrderItems: orders.reduce((sum, order) => sum + order.items.length, 0),
      discrepancyCount: discrepancies.length,
      discrepancies,
    };
  }

  listForCustomer(customerId: string) {
    return this.prisma.order.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: orderInclude,
    });
  }

  async getForCustomer(customerId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: orderInclude,
    });
    if (!order) throw new NotFoundException('Order not found.');
    return order;
  }

  async getCustomerInvoice(customerId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: orderInclude,
    });
    if (!order) throw new NotFoundException('Invoice not found.');
    return {
      invoiceNumber: order.orderNumber,
      issuedAt: order.createdAt,
      orderNumber: order.orderNumber,
      status: order.status,
      currency: order.currency,
      items: order.items.map(item => ({
        product: item.product.name,
        vendor: item.vendor.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice.toString(),
        lineTotal: item.lineTotal.toString(),
      })),
      subtotal: order.subtotal.toString(),
      deliveryFee: order.deliveryFee.toString(),
      taxAmount: order.taxAmount.toString(),
      taxBreakdown: order.taxBreakdown,
      couponDiscount: order.couponDiscount.toString(),
      rewardDiscount: order.rewardDiscount.toString(),
      total: order.total.toString(),
    };
  }
}
