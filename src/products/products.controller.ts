import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { ProductsService } from './products.service';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

class SaveProductReviewDto {
  @IsInt() @Min(1) @Max(5)
  rating!: number;
  @IsOptional() @IsString() @MaxLength(120)
  title?: string;
  @IsOptional() @IsString() @MaxLength(2000)
  comment?: string;
}

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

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
