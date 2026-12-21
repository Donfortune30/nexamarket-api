import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { ProductsService } from './products.service';
import { CategoriesService } from './categories.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

@Controller('categories')
export class CategoriesController {
  constructor(private readonly products: ProductsService, private readonly categories: CategoriesService) {}

  @Get()
  @Public()
  list() { return this.products.listCategories(); }

  @Post('admin')
  @Roles(UserRole.ADMIN)
  create(@Body() dto: CreateCategoryDto) { return this.categories.create(dto); }

  @Patch('admin/:id')
  @Roles(UserRole.ADMIN)
  update(@Param('id') id: string, @Body() dto: UpdateCategoryDto) { return this.categories.update(id, dto); }

  @Delete('admin/:id')
  @Roles(UserRole.ADMIN)
  remove(@Param('id') id: string) { return this.categories.remove(id); }
}
