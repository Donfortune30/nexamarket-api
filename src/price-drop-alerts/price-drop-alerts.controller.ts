import { Controller, Delete, Get, Param, Patch, Post, Body, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { PriceDropAlertsService } from './price-drop-alerts.service';

type CustomerRequest = { user: { id: string } };

@Controller('price-alerts')
@Roles(UserRole.CUSTOMER)
export class PriceDropAlertsController {
  constructor(private readonly alerts: PriceDropAlertsService) {}

  @Get()
  list(@Req() req: CustomerRequest) {
    return this.alerts.listForCustomer(req.user.id);
  }

  @Get(':productId')
  status(@Req() req: CustomerRequest, @Param('productId') productId: string) {
    return this.alerts.getStatus(req.user.id, productId);
  }

  @Post(':productId')
  subscribe(@Req() req: CustomerRequest, @Param('productId') productId: string, @Body() body: Record<string, unknown>) {
    return this.alerts.subscribe(req.user.id, productId, body);
  }

  @Patch(':productId')
  updateTarget(@Req() req: CustomerRequest, @Param('productId') productId: string, @Body() body: Record<string, unknown>) {
    return this.alerts.updateTarget(req.user.id, productId, body);
  }

  @Delete(':productId')
  unsubscribe(@Req() req: CustomerRequest, @Param('productId') productId: string) {
    return this.alerts.unsubscribe(req.user.id, productId);
  }
}
