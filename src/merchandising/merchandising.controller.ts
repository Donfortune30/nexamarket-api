import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { MerchandisingService } from './merchandising.service';

type AdminRequest = { user: { id: string } };

@Controller('merchandising')
export class MerchandisingController {
  constructor(private readonly merchandising: MerchandisingService) {}

  @Get('flash-sales')
  @Public()
  listFlashSalesPublic() {
    return this.merchandising.listFlashSalesPublic();
  }

  @Get('recommendations')
  @Roles(UserRole.CUSTOMER)
  listRecommendations(@Req() request: AdminRequest) {
    return this.merchandising.listRecommendations(request.user.id);
  }

  @Get('featured')
  @Public()
  listFeatured() {
    return this.merchandising.listFeatured();
  }

  @Get('admin/featured')
  @Roles(UserRole.ADMIN)
  listAdminFeatured() {
    return this.merchandising.listAdminFeatured();
  }

  @Post('admin/featured')
  @Roles(UserRole.ADMIN)
  createFeatured(@Req() request: AdminRequest, @Body() body: Record<string, unknown>) {
    return this.merchandising.createFeatured(request.user.id, body);
  }

  @Patch('admin/featured/:id')
  @Roles(UserRole.ADMIN)
  updateFeatured(@Req() request: AdminRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.merchandising.updateFeatured(request.user.id, id, body);
  }

  @Get('admin/flash-sales')
  @Roles(UserRole.ADMIN)
  listFlashSales() {
    return this.merchandising.listFlashSales();
  }

  @Post('admin/flash-sales')
  @Roles(UserRole.ADMIN)
  createFlashSale(@Req() request: AdminRequest, @Body() body: Record<string, unknown>) {
    return this.merchandising.createFlashSale(request.user.id, body);
  }

  @Patch('admin/flash-sales/:id')
  @Roles(UserRole.ADMIN)
  updateFlashSale(@Req() request: AdminRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.merchandising.updateFlashSale(request.user.id, id, body);
  }
}
