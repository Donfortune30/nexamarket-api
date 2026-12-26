import { Module } from '@nestjs/common';
import { PriceDropAlertsModule } from '../price-drop-alerts/price-drop-alerts.module';
import { ScheduledPromotionsController } from './scheduled-promotions.controller';
import { ScheduledPromotionsService } from './scheduled-promotions.service';

@Module({
  imports: [PriceDropAlertsModule],
  controllers: [ScheduledPromotionsController],
  providers: [ScheduledPromotionsService],
})
export class ScheduledPromotionsModule {}
