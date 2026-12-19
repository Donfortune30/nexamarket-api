import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { ModerateProductDto } from './dto/moderate-product.dto';
import { Public } from '../auth/decorators/public.decorator';
import { ProductsService } from './products.service';
import { SaveProductReviewDto } from './dto/save-product-review.dto';


@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get('admin/moderation')
  @Roles(UserRole.ADMIN)
  listAdminModeration(@Query() query: Record<string, string | undefined>) {
    return this.products.listAdminModeration(query);
  }

  @Patch('admin/:id/moderation')
  @Roles(UserRole.ADMIN)
  moderate(@Req() request: { user: { id: string } }, @Param('id') id: string, @Body() dto: ModerateProductDto) {
    return this.products.moderateProduct(request.user.id, id, dto);
  }

  @Get()
  @Public()
  list(@Query() query: Record<string, string | undefined>) {
    return this.products.listPublic(query);
  }

  @Get(':id/reviews')
  @Public()
  listReviews(@Param('id') id: string) {
    return this.products.listPublicReviews(id);
  }

  @Post(':id/reviews')
  saveReview(@Req() request: { user: { id: string } }, @Param('id') id: string, @Body() dto: SaveProductReviewDto) {
    return this.products.saveReview(request.user.id, id, dto);
  }

  @Get(':id')
  @Public()
  getById(@Param('id') id: string) {
    return this.products.getPublicById(id);
  }
}
