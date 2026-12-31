import { Module } from '@nestjs/common';
import { NexaWebhookDeliveryService } from './nexa-webhook-delivery.service';

@Module({
  providers: [NexaWebhookDeliveryService],
  exports: [NexaWebhookDeliveryService],
})
export class NexaWebhookDeliveryModule {}
