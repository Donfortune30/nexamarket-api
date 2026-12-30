import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { MarketplacePluginsService } from './marketplace-plugins.service';

@Controller('storefront/plugins')
export class StorefrontPluginsController {
  constructor(private readonly plugins: MarketplacePluginsService) {}

  @Get()
  @Public()
  registry() {
    return this.plugins.storefrontRegistry();
  }
}
