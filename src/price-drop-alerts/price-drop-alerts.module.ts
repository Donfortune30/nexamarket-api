import { Module } from '@nestjs/common';
import { PriceDropAlertsController } from './price-drop-alerts.controller';
import { PriceDropAlertsService } from './price-drop-alerts.service';

@Module({
  controllers: [PriceDropAlertsController],
  providers: [PriceDropAlertsService],
  exports: [PriceDropAlertsService],
})
export class PriceDropAlertsModule {}
