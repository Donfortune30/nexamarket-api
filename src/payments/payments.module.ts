import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PayoutsModule } from '../payouts/payouts.module';
import { NexaWebhookDeliveryModule } from '../marketplace-plugins/nexa-webhook-delivery.module';

@Module({ imports: [PayoutsModule, NexaWebhookDeliveryModule], controllers: [PaymentsController], providers: [PaymentsService] })
export class PaymentsModule {}
