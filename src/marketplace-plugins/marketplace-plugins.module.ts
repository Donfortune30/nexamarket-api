import { Module } from '@nestjs/common';
import { MarketplacePluginsController } from './marketplace-plugins.controller';
import { StorefrontPluginsController } from './storefront-plugins.controller';
import { MarketplacePluginsService } from './marketplace-plugins.service';
import { MarketplacePluginRuntimeService } from './marketplace-plugin-runtime.service';
import { ProductImportsModule } from '../product-imports/product-imports.module';
import { ScheduledPromotionsModule } from '../scheduled-promotions/scheduled-promotions.module';
import { MerchandisingModule } from '../merchandising/merchandising.module';
import { ProductsModule } from '../products/products.module';
import { PrintifySupplierService } from './printify-supplier.service';
import { PrintfulSupplierService } from './printful-supplier.service';
import { StoreContentPagesService } from './store-content-pages.service';
import { PublicContentPagesController } from './public-content-pages.controller';
import { AdminContentPagesController } from './admin-content-pages.controller';
import { NexaApiGatewayService } from './nexa-api-gateway.service';
import { NexaApiGatewayController } from './nexa-api-gateway.controller';
import { NexaApiKeyGuard } from './nexa-api-key.guard';
import { NexaPublicApiController } from './nexa-public-api.controller';
import { NexaWebhookDeliveryService } from './nexa-webhook-delivery.service';
@Module({imports:[ProductImportsModule,ScheduledPromotionsModule,MerchandisingModule,ProductsModule],controllers:[MarketplacePluginsController,StorefrontPluginsController,PublicContentPagesController,AdminContentPagesController,NexaApiGatewayController,NexaPublicApiController],providers:[MarketplacePluginsService,MarketplacePluginRuntimeService,PrintifySupplierService,PrintfulSupplierService,StoreContentPagesService,NexaApiGatewayService,NexaApiKeyGuard,NexaWebhookDeliveryService],exports:[NexaWebhookDeliveryService]})
export class MarketplacePluginsModule {}
