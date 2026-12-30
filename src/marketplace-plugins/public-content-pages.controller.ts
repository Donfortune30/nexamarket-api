import { Controller, Get, Param } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { StoreContentPagesService } from './store-content-pages.service';

@Controller('content/pages')
export class PublicContentPagesController {
  constructor(private readonly pages: StoreContentPagesService) {}

  @Get(':slug')
  @Public()
  getPublished(@Param('slug') slug: string) {
    return this.pages.getPublished(slug);
  }
}
