import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PayoutsModule } from '../payouts/payouts.module';
import { RewardsModule } from '../rewards/rewards.module';

@Module({ imports: [PayoutsModule, RewardsModule], controllers: [PaymentsController], providers: [PaymentsService] })
export class PaymentsModule {}
