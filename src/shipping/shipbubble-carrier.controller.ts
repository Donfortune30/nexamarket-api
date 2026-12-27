import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ShipbubbleCarrierService } from './shipbubble-carrier.service';

type AdminRequest = { user: { id: string } };

@Controller('shipping')
export class ShipbubbleCarrierController {
  constructor(private readonly shipbubble: ShipbubbleCarrierService) {}

  @Post('webhooks/shipbubble/:token')
  @Public()
  webhook(@Param('token') token: string, @Body() payload: Record<string, any>) {
    return this.shipbubble.webhook(token, payload);
  }

  @Get('admin/carriers/shipbubble/status')
  @Roles(UserRole.ADMIN)
  status() { return this.shipbubble.status(); }

  @Post('admin/carriers/shipbubble/addresses/validate')
  @Roles(UserRole.ADMIN)
  validateAddress(@Body() payload: Record<string, any>) { return this.shipbubble.validateAddress(payload); }

  @Post('admin/carriers/shipbubble/quotes')
  @Roles(UserRole.ADMIN)
  quote(@Body() payload: Record<string, any>) { return this.shipbubble.quote(payload); }

  @Post('admin/carriers/shipbubble/shipments/:vendorOrderId')
  @Roles(UserRole.ADMIN)
  book(@Req() request: AdminRequest, @Param('vendorOrderId') vendorOrderId: string, @Body() payload: Record<string, any>) {
    return this.shipbubble.book(request.user.id, vendorOrderId, payload);
  }

  @Post('admin/carriers/shipbubble/shipments/:vendorOrderId/track')
  @Roles(UserRole.ADMIN)
  track(@Req() request: AdminRequest, @Param('vendorOrderId') vendorOrderId: string) {
    return this.shipbubble.track(request.user.id, vendorOrderId);
  }
}
