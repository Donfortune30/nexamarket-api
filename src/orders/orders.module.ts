import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { CustomerDeliveryConfirmationController } from './customer-delivery-confirmation.controller';
import { CustomerDeliveryConfirmationService } from './customer-delivery-confirmation.service';

@Module({
  controllers: [OrdersController, CustomerDeliveryConfirmationController],
  providers: [OrdersService, CustomerDeliveryConfirmationService],
})
export class OrdersModule {}
