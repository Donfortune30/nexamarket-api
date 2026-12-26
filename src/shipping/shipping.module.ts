import { Module } from '@nestjs/common';
import { ShippingController } from './shipping.controller';
import { ShippingService } from './shipping.service';
import { SendboxCarrierController } from './sendbox-carrier.controller';
import { SendboxCarrierService } from './sendbox-carrier.service';

@Module({
  controllers: [ShippingController, SendboxCarrierController],
  providers: [ShippingService, SendboxCarrierService],
})
export class ShippingModule {}
