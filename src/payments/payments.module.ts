import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PayoutsModule } from '../payouts/payouts.module';

@Module({ imports: [PayoutsModule], controllers: [PaymentsController], providers: [PaymentsService] })
export class PaymentsModule {}
