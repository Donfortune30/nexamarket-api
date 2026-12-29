import { Controller, Get, Post, Query, Param } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { CjSupplierService } from './cj-supplier.service';

@Controller('admin/product-imports/cj')
@Roles(UserRole.ADMIN)
export class CjSupplierController {
  constructor(private readonly service: CjSupplierService) {}
  @Get('status') status() { return this.service.status(); }
  @Get('search') search(@Query('q') q: string, @Query('page') page?: string, @Query('countryCode') countryCode?: string) {
    return this.service.search(q, Number(page) || 1, String(countryCode || 'CN').slice(0, 2).toUpperCase());
  }
  @Post('sources/:sourceId/products/:pid/import') importProduct(@Param('sourceId') sourceId: string, @Param('pid') pid: string) {
    return this.service.stageProduct(sourceId, pid);
  }
}
