import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma, ProductStatus, VendorStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOrderDto } from './dto/create-order.dto';

const orderInclude = {
  items: {
    include: {
      product: { select: { id: true, name: true, slug: true, images: true } },
      vendor: { select: { id: true, name: true, slug: true } },
    },
  },
  vendorOrders: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      vendor: { select: { id: true, name: true, slug: true } },
      items: {
        include: {
          product: { select: { id: true, name: true, slug: true, images: true } },
        },
      },
    },
  },
} satisfies Prisma.OrderInclude;

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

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
      city: dto.shippingAddress.city.trim(),
      state: dto.shippingAddress.state.trim(),
      country: dto.shippingAddress.country.trim(),
    };
    if (Object.values(address).some(value => !value)) {
      throw new BadRequestException('Complete all delivery address fields before placing the order.');
    }

    try {
      return await this.prisma.$transaction(async tx => {
        const user = await tx.user.findFirst({
          where: { id: customerId, isActive: true },
          select: { id: true },
        });
        if (!user) throw new NotFoundException('Customer account was not found or is inactive.');

        const cart = await tx.cart.findUnique({
          where: { userId: customerId },
          include: {
            items: {
              include: {
                product: {
                  include: { vendor: { select: { id: true, name: true, status: true } } },
                },
              },
            },
          },
        });
        if (!cart || cart.items.length === 0) {
          throw new BadRequestException('Your cart is empty. Add products before placing an order.');
        }

        for (const item of cart.items) {
          if (item.product.status !== ProductStatus.ACTIVE || item.product.vendor.status !== VendorStatus.APPROVED) {
            throw new ConflictException(`${item.product.name} is no longer available. Refresh your cart and try again.`);
          }
          if (item.quantity > item.product.stock) {
            throw new ConflictException(`Only ${item.product.stock} unit(s) of ${item.product.name} are currently available.`);
          }
        }

        const vendorGroups = new Map<string, { subtotal: Prisma.Decimal; items: typeof cart.items }>();
        let subtotal = new Prisma.Decimal(0);
        for (const item of cart.items) {
          const lineTotal = item.product.price.mul(item.quantity);
          subtotal = subtotal.add(lineTotal);
          const group = vendorGroups.get(item.product.vendorId) ?? {
            subtotal: new Prisma.Decimal(0),
            items: [],
          };
          group.subtotal = group.subtotal.add(lineTotal);
          group.items.push(item);
          vendorGroups.set(item.product.vendorId, group);
        }

        const order = await tx.order.create({
          data: {
            orderNumber: `NXM-${Date.now()}-${randomBytes(3).toString('hex').toUpperCase()}`,
            customerId,
            status: OrderStatus.PENDING,
            subtotal,
            deliveryFee: new Prisma.Decimal(0),
            total: subtotal,
            currency: 'NGN',
            shippingAddress: address as Prisma.InputJsonValue,
            idempotencyKey: scopedKey,
          },
          select: { id: true },
        });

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
              unitPrice: item.product.price,
              lineTotal: item.product.price.mul(item.quantity),
            })),
          });
        }

        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
        return tx.order.findUniqueOrThrow({
          where: { id: order.id },
          include: orderInclude,
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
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
}
