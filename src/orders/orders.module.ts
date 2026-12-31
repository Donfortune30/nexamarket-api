import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { CustomerDeliveryConfirmationController } from './customer-delivery-confirmation.controller';
import { CustomerDeliveryConfirmationService } from './customer-delivery-confirmation.service';
import { RewardsModule } from '../rewards/rewards.module';
import { CouponsModule } from '../coupons/coupons.module';
import { NexaWebhookDeliveryModule } from '../marketplace-plugins/nexa-webhook-delivery.module';

@Module({
  imports: [RewardsModule, CouponsModule, NexaWebhookDeliveryModule],
  controllers: [OrdersController, CustomerDeliveryConfirmationController],
  providers: [OrdersService, CustomerDeliveryConfirmationService],
})
export class OrdersModule {}
