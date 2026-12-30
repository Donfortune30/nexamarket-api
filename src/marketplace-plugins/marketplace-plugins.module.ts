import { Module } from '@nestjs/common';
import { MarketplacePluginsController } from './marketplace-plugins.controller';
import { StorefrontPluginsController } from './storefront-plugins.controller';
import { MarketplacePluginsService } from './marketplace-plugins.service';
import { MarketplacePluginRuntimeService } from './marketplace-plugin-runtime.service';
import { ProductImportsModule } from '../product-imports/product-imports.module';
import { ScheduledPromotionsModule } from '../scheduled-promotions/scheduled-promotions.module';
import { MerchandisingModule } from '../merchandising/merchandising.module';
import { ProductsModule } from '../products/products.module';
import { StoreContentModule } from '../content-manager/store-content.module';
import { PrintifySupplierService } from './printify-supplier.service';
import { PrintfulSupplierService } from './printful-supplier.service';
@Module({imports:[ProductImportsModule,ScheduledPromotionsModule,MerchandisingModule,ProductsModule,StoreContentModule],controllers:[MarketplacePluginsController,StorefrontPluginsController],providers:[MarketplacePluginsService,MarketplacePluginRuntimeService,PrintifySupplierService,PrintfulSupplierService]})
export class MarketplacePluginsModule {}
