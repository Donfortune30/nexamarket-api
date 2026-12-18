import { Controller, Get, Param, Query } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { ProductsService } from './products.service';

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @Public()
  list(@Query() query: Record<string, string | undefined>) {
    return this.products.listPublic(query);
  }

  @Get(':id')
  @Public()
  getById(@Param('id') id: string) {
    return this.products.getPublicById(id);
  }
}
