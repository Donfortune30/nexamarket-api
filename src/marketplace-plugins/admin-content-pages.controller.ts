import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { StoreContentPagesService } from './store-content-pages.service';

@Controller('admin/content/pages')
@Roles(UserRole.ADMIN)
export class AdminContentPagesController {
  constructor(private readonly pages: StoreContentPagesService) {}

  @Get()
  list() { return this.pages.list(); }

  @Post()
  save(@Body() body: any, @Req() req: { user?: { id?: string } }) {
    return this.pages.save(body, req.user?.id);
  }

  @Post(':id/publish')
  publish(@Param('id') id: string, @Req() req: { user?: { id?: string } }) {
    return this.pages.publish(id, req.user?.id);
  }

  @Post(':id/archive')
  archive(@Param('id') id: string, @Req() req: { user?: { id?: string } }) {
    return this.pages.archive(id, req.user?.id);
  }
}
