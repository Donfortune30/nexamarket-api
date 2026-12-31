import { Module } from '@nestjs/common';
import { VendorsController } from './vendors.controller';
import { VendorsService } from './vendors.service';
import { BusinessVerificationStorageService } from './business-verification-storage.service';
import { NexaWebhookDeliveryModule } from '../marketplace-plugins/nexa-webhook-delivery.module';

@Module({ imports: [NexaWebhookDeliveryModule],
  controllers: [VendorsController],
  providers: [VendorsService, BusinessVerificationStorageService],
})
export class VendorsModule {}
