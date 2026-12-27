import { Module } from '@nestjs/common';
import { ShippingController } from './shipping.controller';
import { ShippingService } from './shipping.service';
import { SendboxCarrierController } from './sendbox-carrier.controller';
import { SendboxCarrierService } from './sendbox-carrier.service';
import { ShipbubbleCarrierController } from './shipbubble-carrier.controller';
import { ShipbubbleCarrierService } from './shipbubble-carrier.service';

@Module({
  controllers: [ShippingController, SendboxCarrierController, ShipbubbleCarrierController],
  providers: [ShippingService, SendboxCarrierService, ShipbubbleCarrierService],
})
export class ShippingModule {}
