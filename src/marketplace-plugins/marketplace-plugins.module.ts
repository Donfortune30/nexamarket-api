import { Module } from '@nestjs/common';
import { MarketplacePluginsController } from './marketplace-plugins.controller';
import { MarketplacePluginsService } from './marketplace-plugins.service';
@Module({controllers:[MarketplacePluginsController],providers:[MarketplacePluginsService]})
export class MarketplacePluginsModule {}
