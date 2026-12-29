import { Module } from '@nestjs/common';
import { PriceDropAlertsModule } from '../price-drop-alerts/price-drop-alerts.module';
import { ScheduledPromotionsService } from './scheduled-promotions.service';

@Module({
  imports: [PriceDropAlertsModule],
  providers: [ScheduledPromotionsService],
  exports: [ScheduledPromotionsService],
})
export class ScheduledPromotionsModule {}
