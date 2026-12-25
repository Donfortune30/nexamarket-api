import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { OrderOperationalCaseStatus, Prisma, VendorOrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RewardsService } from '../rewards/rewards.service';

const confirmationNote = 'Customer confirmed receipt of this shipment.';

@Injectable()
export class CustomerDeliveryConfirmationService {
  constructor(private readonly prisma: PrismaService, private readonly rewards: RewardsService) {}

  async confirm(customerId: string, orderId: string, vendorOrderId: string) {
    try {
      return await this.prisma.$transaction(async tx => {
        const shipment = await tx.vendorOrder.findFirst({
          where: { id: vendorOrderId, orderId, order: { customerId } },
          select: {
            id: true, status: true, orderId: true,
            order: { select: { id: true, customerId: true } },
          },
        });
        if (!shipment) throw new NotFoundException('Shipment not found for this customer order.');

        const previous = await tx.vendorOrderStatusHistory.findFirst({
          where: { vendorOrderId, actorRole: 'CUSTOMER', note: confirmationNote },
          orderBy: { createdAt: 'asc' },
          select: { id: true, createdAt: true, changedById: true },
        });
        if (previous) {
          if (previous.changedById !== customerId) throw new ConflictException('This shipment has already been confirmed.');
          return { confirmed: true, alreadyConfirmed: true, confirmedAt: previous.createdAt };
        }

        if (shipment.status !== VendorOrderStatus.DELIVERED) {
          throw new ConflictException('You can confirm receipt only after the seller marks this shipment as delivered.');
        }

        const activeCase = await tx.orderOperationalCase.findFirst({
          where: {
            orderId,
            status: { in: [OrderOperationalCaseStatus.OPEN, OrderOperationalCaseStatus.IN_REVIEW] },
          },
          select: { id: true },
        });
        if (activeCase) {
          throw new ConflictException('Resolve or close your open order issue before confirming delivery.');
        }

        const event = await tx.vendorOrderStatusHistory.create({
          data: {
            vendorOrderId,
            fromStatus: VendorOrderStatus.DELIVERED,
            toStatus: VendorOrderStatus.DELIVERED,
            actorRole: 'CUSTOMER',
            changedById: customerId,
            note: confirmationNote,
          },
          select: { id: true, createdAt: true },
        });
        const vendor = await tx.vendorOrder.findUnique({
          where: { id: vendorOrderId },
          select: { vendor: { select: { ownerId: true, name: true } }, order: { select: { orderNumber: true } } },
        });
        if (vendor?.vendor.ownerId) {
          await tx.notification.create({
            data: {
              userId: vendor.vendor.ownerId,
              type: 'DELIVERY_CONFIRMED',
              title: 'Customer confirmed delivery',
              message: `The customer confirmed receipt of order ${vendor.order.orderNumber} from ${vendor.vendor.name}.`,
              href: '/vendor/orders',
            },
          });
        }
        await this.rewards.awardForCompletedOrder(tx, orderId);
        return { confirmed: true, alreadyConfirmed: false, confirmedAt: event.createdAt };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('This shipment changed while confirmation was being saved. Refresh and try again.');
      }
      throw error;
    }
  }
}
