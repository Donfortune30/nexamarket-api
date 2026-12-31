import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PayoutsModule } from '../payouts/payouts.module';
import { MarketplacePluginsModule } from '../marketplace-plugins/marketplace-plugins.module';

@Module({ imports: [PayoutsModule, MarketplacePluginsModule], controllers: [PaymentsController], providers: [PaymentsService] })
export class PaymentsModule {}
