import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { CouponsService } from './coupons.service';

type CouponRequest = { user: { id: string } };

@Controller('coupons')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Post('validate')
  @Roles(UserRole.CUSTOMER)
  validate(@Req() req: CouponRequest, @Body() body: Record<string, unknown>) {
    return this.coupons.validateForCart(req.user.id, body);
  }

  @Get('admin')
  @Roles(UserRole.ADMIN)
  listAdmin() {
    return this.coupons.listAdmin();
  }

  @Post('admin')
  @Roles(UserRole.ADMIN)
  create(@Req() req: CouponRequest, @Body() body: Record<string, unknown>) {
    return this.coupons.create(req.user.id, body);
  }

  @Patch('admin/:id')
  @Roles(UserRole.ADMIN)
  update(@Req() req: CouponRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.coupons.update(req.user.id, id, body);
  }

  @Get('admin/:id/redemptions')
  @Roles(UserRole.ADMIN)
  redemptions(@Param('id') id: string) {
    return this.coupons.listRedemptions(id);
  }
}
