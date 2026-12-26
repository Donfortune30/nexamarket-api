import { Injectable } from '@nestjs/common';
import { ProductStatus, VendorStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PriceDropAlertsService } from '../price-drop-alerts/price-drop-alerts.service';

@Injectable()
export class ScheduledPromotionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly priceAlerts: PriceDropAlertsService,
  ) {}

  async processDuePromotions(now = new Date()) {
    const due = await this.prisma.product.findMany({
      where: {
        status: ProductStatus.ACTIVE,
        vendor: { status: VendorStatus.APPROVED },
        promotionPrice: { not: null },
        promotionStartsAt: { lte: now },
        OR: [{ promotionEndsAt: null }, { promotionEndsAt: { gt: now } }],
        AND: [{ OR: [{ publishAt: null }, { publishAt: { lte: now } }] }],
        promotionNotifiedAt: null,
      },
      select: { id: true, name: true, price: true, promotionPrice: true },
      orderBy: { promotionStartsAt: 'asc' },
      take: 200,
    });

    let activated = 0;
    let notified = 0;
    for (const product of due) {
      const result = await this.prisma.$transaction(async tx => {
        const claimed = await tx.product.updateMany({
          where: { id: product.id, promotionNotifiedAt: null, status: ProductStatus.ACTIVE },
          data: { promotionNotifiedAt: now },
        });
        if (claimed.count !== 1) return false;
        await this.priceAlerts.notifyPriceDropSubscribers(
          tx,
          product.id,
          product.name,
          product.price,
          product.promotionPrice!,
        );
        return true;
      });
      if (result) {
        activated += 1;
        notified += 1;
      }
    }
    return { checked: due.length, activated, notificationsProcessed: notified, processedAt: now.toISOString() };
  }
}
