import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { ModerateProductDto } from './dto/moderate-product.dto';
import { AdminCreateProductDto } from './dto/admin-create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { Public } from '../auth/decorators/public.decorator';
import { ProductsService } from './products.service';
import { SaveProductReviewDto } from './dto/save-product-review.dto';
import { ModerateReviewDto } from './dto/moderate-review.dto';


@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Post('admin')
  @Roles(UserRole.ADMIN)
  createAdminProduct(@Req() request: { user: { id: string } }, @Body() dto: AdminCreateProductDto) {
    return this.products.createForAdmin(request.user.id, dto);
  }

  @Patch('admin/:id')
  @Roles(UserRole.ADMIN)
  updateAdminProduct(@Req() request: { user: { id: string } }, @Param('id') id: string, @Body() dto: UpdateProductDto) {
    return this.products.updateForAdmin(request.user.id, id, dto);
  }

  @Get('admin/reviews')
  @Roles(UserRole.ADMIN)
  listAdminReviews(@Query() query: Record<string, string | undefined>) {
    return this.products.listAdminReviews(query);
  }

  @Patch('admin/reviews/:id/status')
  @Roles(UserRole.ADMIN)
  moderateReview(@Req() request: { user: { id: string } }, @Param('id') id: string, @Body() dto: ModerateReviewDto) {
    return this.products.moderateReview(request.user.id, id, dto);
  }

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
