import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { UpdateStockDto } from './dto/update-stock.dto';
import { ProductsService } from './products.service';

@Controller('vendors/products')
@Roles(UserRole.VENDOR)
export class VendorProductsController {
  constructor(private readonly products: ProductsService) {}

  @Post()
  create(@Req() req: { user: { id: string } }, @Body() dto: CreateProductDto) {
    return this.products.createForVendor(req.user.id, dto);
  }

  @Get()
  list(@Req() req: { user: { id: string } }, @Query() query: Record<string, string | undefined>) {
    return this.products.listForVendor(req.user.id, query);
  }

  @Patch(':id')
  update(
    @Req() req: { user: { id: string } },
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.products.updateForVendor(req.user.id, id, dto);
  }

  @Patch(':id/stock')
  updateStock(
    @Req() req: { user: { id: string } },
    @Param('id') id: string,
    @Body() dto: UpdateStockDto,
  ) {
    return this.products.updateStock(req.user.id, id, dto.stock, dto.reason);
  }

  @Delete(':id')
  archive(@Req() req: { user: { id: string } }, @Param('id') id: string) {
    return this.products.archiveForVendor(req.user.id, id);
  }
}
