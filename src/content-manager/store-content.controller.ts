import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { StoreContentStatus, UserRole } from '@prisma/client';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Roles } from '../auth/decorators/roles.decorator';
import { StoreContentService } from './store-content.service';

class CreateStoreContentPageDto {
  @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) @MaxLength(120)
  slug!: string;

  @IsString() @MinLength(2) @MaxLength(180)
  title!: string;

  @IsString() @MinLength(1) @MaxLength(40000)
  body!: string;

  @IsOptional() @IsString() @MaxLength(320)
  summary?: string;

  @IsOptional() @IsString() @MaxLength(180)
  seoTitle?: string;

  @IsOptional() @IsString() @MaxLength(320)
  seoDescription?: string;
}

class UpdateStoreContentPageDto {
  @IsOptional() @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) @MaxLength(120)
  slug?: string;

  @IsOptional() @IsString() @MinLength(2) @MaxLength(180)
  title?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(40000)
  body?: string;

  @IsOptional() @IsString() @MaxLength(320)
  summary?: string | null;

  @IsOptional() @IsString() @MaxLength(180)
  seoTitle?: string | null;

  @IsOptional() @IsString() @MaxLength(320)
  seoDescription?: string | null;
}

@Controller('admin/content/pages')
@Roles(UserRole.ADMIN)
export class AdminStoreContentController {
  constructor(private readonly content: StoreContentService) {}

  @Get()
  list(@Query('status') status?: string) {
    const allowed = Object.values(StoreContentStatus);
    return this.content.list(allowed.includes(status as StoreContentStatus) ? status as StoreContentStatus : undefined);
  }

  @Get('overview')
  overview() {
    return this.content.overview();
  }

  @Post()
  create(@Body() body: CreateStoreContentPageDto, @Req() req: { user?: { id?: string } }) {
    return this.content.create(body, req.user?.id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateStoreContentPageDto, @Req() req: { user?: { id?: string } }) {
    return this.content.update(id, body, req.user?.id);
  }

  @Post(':id/publish')
  publish(@Param('id') id: string) {
    return this.content.publish(id);
  }

  @Post(':id/archive')
  archive(@Param('id') id: string) {
    return this.content.archive(id);
  }
}
