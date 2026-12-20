import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { SaveShippingRateDto } from './dto/save-shipping-rate.dto';
import { ShippingService } from './shipping.service';

@Controller('shipping')
export class ShippingController {
  constructor(private readonly shipping: ShippingService) {}

  @Get('quote') @Public()
  quote(@Query('country') country: string, @Query('state') state: string, @Query('city') city?: string) { return this.shipping.quote(country, state, city); }

  @Get('admin/rates') @Roles(UserRole.ADMIN)
  listAdmin() { return this.shipping.listAdmin(); }

  @Post('admin/rates') @Roles(UserRole.ADMIN)
  create(@Req() req: { user: { id: string } }, @Body() dto: SaveShippingRateDto) { return this.shipping.create(req.user.id, dto); }

  @Patch('admin/rates/:id') @Roles(UserRole.ADMIN)
  update(@Req() req: { user: { id: string } }, @Param('id') id: string, @Body() dto: SaveShippingRateDto) { return this.shipping.update(req.user.id, id, dto); }

  @Patch('admin/rates/:id/deactivate') @Roles(UserRole.ADMIN)
  deactivate(@Param('id') id: string) { return this.shipping.deactivate(id); }
}
