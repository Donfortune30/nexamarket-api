import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ProductStatus, VendorStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PriceDropAlertsService } from '../price-drop-alerts/price-drop-alerts.service';

@Injectable()
export class ScheduledPromotionsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ScheduledPromotionsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly priceAlerts: PriceDropAlertsService,
  ) {}

  onModuleInit() {
    // The database-backed advisory lock makes this safe across API instances.
    // A restart simply causes the next poll to catch up on any due promotions.
    void this.runSafely();
    this.timer = setInterval(() => void this.runSafely(), 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async runSafely() {
    try {
      const result = await this.processDuePromotions();
      if (result.processed > 0) this.logger.log(`Activated ${result.processed} scheduled promotions.`);
    } catch (error) {
      this.logger.error('Scheduled promotion processing failed.', error instanceof Error ? error.stack : String(error));
    }
  }

  async processDuePromotions(now = new Date()) {
    return this.prisma.$transaction(async tx => {
      const locks = await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(91427031::bigint) AS locked`;
      if (!locks[0]?.locked) return { processed: 0, skipped: true, processedAt: now.toISOString() };

      const due = await tx.product.findMany({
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

      let processed = 0;
      for (const product of due) {
        const claimed = await tx.product.updateMany({
          where: { id: product.id, promotionNotifiedAt: null, status: ProductStatus.ACTIVE },
          data: { promotionNotifiedAt: now },
        });
        if (claimed.count !== 1) continue;
        await this.priceAlerts.notifyPriceDropSubscribers(
          tx, product.id, product.name, product.price, product.promotionPrice!,
        );
        processed += 1;
      }
      return { processed, skipped: false, processedAt: now.toISOString() };
    }, { timeout: 30_000 });
  }
}
