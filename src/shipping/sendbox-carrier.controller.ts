import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { SendboxCarrierService } from './sendbox-carrier.service';
import { Public } from '../auth/decorators/public.decorator';

type AdminRequest = { user: { id: string } };

@Controller('shipping')
export class SendboxCarrierController {
  constructor(private readonly sendbox: SendboxCarrierService) {}

  @Post('webhooks/sendbox/:token')
  @Public()
  webhook(@Param('token') token: string, @Body() payload: Record<string, any>) {
    return this.sendbox.webhook(token, payload);
  }

  @Get('admin/carriers/sendbox/status')
  @Roles(UserRole.ADMIN)
  status() { return this.sendbox.status(); }

  @Post('admin/carriers/sendbox/quotes')
  @Roles(UserRole.ADMIN)
  quote(@Body() payload: Record<string, any>) { return this.sendbox.quote(payload); }

  @Post('admin/carriers/sendbox/shipments/:vendorOrderId')
  @Roles(UserRole.ADMIN)
  book(@Req() request: AdminRequest, @Param('vendorOrderId') vendorOrderId: string, @Body() payload: Record<string, any>) {
    return this.sendbox.book(request.user.id, vendorOrderId, payload);
  }

  @Post('admin/carriers/sendbox/shipments/:vendorOrderId/track')
  @Roles(UserRole.ADMIN)
  track(@Req() request: AdminRequest, @Param('vendorOrderId') vendorOrderId: string) {
    return this.sendbox.track(request.user.id, vendorOrderId);
  }
}
