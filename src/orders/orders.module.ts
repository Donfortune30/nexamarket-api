import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { CustomerDeliveryConfirmationController } from './customer-delivery-confirmation.controller';
import { CustomerDeliveryConfirmationService } from './customer-delivery-confirmation.service';
import { RewardsModule } from '../rewards/rewards.module';
import { CouponsModule } from '../coupons/coupons.module';
import { MarketplacePluginsModule } from '../marketplace-plugins/marketplace-plugins.module';

@Module({
  imports: [RewardsModule, CouponsModule, MarketplacePluginsModule],
  controllers: [OrdersController, CustomerDeliveryConfirmationController],
  providers: [OrdersService, CustomerDeliveryConfirmationService],
})
export class OrdersModule {}
