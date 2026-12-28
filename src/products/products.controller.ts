import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { ModerateProductDto } from './dto/moderate-product.dto';
import { AdminCreateProductDto } from './dto/admin-create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { Public } from '../auth/decorators/public.decorator';
import { ProductsService } from './products.service';
import { SaveProductReviewDto } from './dto/save-product-review.dto';
import { ModerateReviewDto } from './dto/moderate-review.dto';
import { CreateProductQuestionDto } from './dto/create-product-question.dto';
import { AnswerProductQuestionDto } from './dto/answer-product-question.dto';
import { ModerateProductQuestionDto } from './dto/moderate-product-question.dto';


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

  @Get('admin/questions')
  @Roles(UserRole.ADMIN)
  listAdminQuestions(@Query() query: Record<string, string | undefined>) {
    return this.products.listAdminQuestions(query);
  }

  @Patch('admin/questions/:id/status')
  @Roles(UserRole.ADMIN)
  moderateQuestion(@Req() request: { user: { id: string } }, @Param('id') id: string, @Body() dto: ModerateProductQuestionDto) {
    return this.products.moderateProductQuestion(request.user.id, id, dto);
  }

  @Get('vendor/questions')
  @Roles(UserRole.VENDOR)
  listVendorQuestions(@Req() request: { user: { id: string } }, @Query() query: Record<string, string | undefined>) {
    return this.products.listVendorQuestions(request.user.id, query);
  }

  @Post('vendor/questions/:id/answer')
  @Roles(UserRole.VENDOR)
  answerQuestion(@Req() request: { user: { id: string } }, @Param('id') id: string, @Body() dto: AnswerProductQuestionDto) {
    return this.products.answerProductQuestion(request.user.id, id, dto.answer);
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

  @Get(':id/questions')
  @Public()
  listQuestions(@Param('id') id: string) {
    return this.products.listPublicQuestions(id);
  }

  @Post(':id/questions')
  @Roles(UserRole.CUSTOMER)
  createQuestion(@Req() request: { user: { id: string } }, @Param('id') id: string, @Body() dto: CreateProductQuestionDto) {
    return this.products.createProductQuestion(request.user.id, id, dto.question);
  }

  @Get(':id/reviews')
  @Public()
  listReviews(@Param('id') id: string) {
    return this.products.listPublicReviews(id);
  }

  @Post(':id/reviews')
  @Roles(UserRole.CUSTOMER)
  saveReview(@Req() request: { user: { id: string } }, @Param('id') id: string, @Body() dto: SaveProductReviewDto) {
    return this.products.saveReview(request.user.id, id, dto);
  }

  @Get(':id/back-in-stock')
  @Roles(UserRole.CUSTOMER)
  getBackInStockStatus(@Req() request: { user: { id: string } }, @Param('id') id: string) {
    return this.products.getBackInStockStatus(request.user.id, id);
  }

  @Post(':id/back-in-stock')
  @Roles(UserRole.CUSTOMER)
  subscribeBackInStock(@Req() request: { user: { id: string } }, @Param('id') id: string) {
    return this.products.subscribeBackInStock(request.user.id, id);
  }

  @Delete(':id/back-in-stock')
  @Roles(UserRole.CUSTOMER)
  unsubscribeBackInStock(@Req() request: { user: { id: string } }, @Param('id') id: string) {
    return this.products.unsubscribeBackInStock(request.user.id, id);
  }

  @Get(':id')
  @Public()
  getById(@Param('id') id: string) {
    return this.products.getPublicById(id);
  }
}
