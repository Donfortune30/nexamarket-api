import { Module } from '@nestjs/common';
import { MarketplacePluginsController } from './marketplace-plugins.controller';
import { MarketplacePluginsService } from './marketplace-plugins.service';
import { MarketplacePluginRuntimeService } from './marketplace-plugin-runtime.service';
import { ProductImportsModule } from '../product-imports/product-imports.module';
import { ScheduledPromotionsModule } from '../scheduled-promotions/scheduled-promotions.module';
import { PrintifySupplierService } from './printify-supplier.service';
import { PrintfulSupplierService } from './printful-supplier.service';
@Module({imports:[ProductImportsModule,ScheduledPromotionsModule],controllers:[MarketplacePluginsController],providers:[MarketplacePluginsService,MarketplacePluginRuntimeService,PrintifySupplierService,PrintfulSupplierService]})
export class MarketplacePluginsModule {}
