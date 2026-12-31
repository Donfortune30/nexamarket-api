import { Module } from '@nestjs/common';
import { CategoriesController } from './categories.controller';
import { ProductsController } from './products.controller';
import { VendorProductsController } from './vendor-products.controller';
import { ProductsService } from './products.service';
import { CategoriesService } from './categories.service';
import { PriceDropAlertsModule } from '../price-drop-alerts/price-drop-alerts.module';
import { NexaWebhookDeliveryModule } from '../marketplace-plugins/nexa-webhook-delivery.module';

@Module({
  imports: [PriceDropAlertsModule, NexaWebhookDeliveryModule],
  controllers: [ProductsController, VendorProductsController, CategoriesController],
  providers: [ProductsService, CategoriesService],
  exports: [ProductsService],
})
export class ProductsModule {}
