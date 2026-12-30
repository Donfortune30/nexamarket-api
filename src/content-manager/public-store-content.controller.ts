import { Controller, Get, Param } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { StoreContentService } from './store-content.service';

@Controller('content/pages')
export class PublicStoreContentController {
  constructor(private readonly content: StoreContentService) {}

  @Get(':slug')
  @Public()
  getPublished(@Param('slug') slug: string) {
    return this.content.getPublished(slug);
  }
}
