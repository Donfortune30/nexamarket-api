import { Module } from '@nestjs/common';
import { VendorsController } from './vendors.controller';
import { VendorsService } from './vendors.service';
import { BusinessVerificationStorageService } from './business-verification-storage.service';
import { MarketplacePluginsModule } from '../marketplace-plugins/marketplace-plugins.module';

@Module({ imports: [MarketplacePluginsModule],
  controllers: [VendorsController],
  providers: [VendorsService, BusinessVerificationStorageService],
})
export class VendorsModule {}
