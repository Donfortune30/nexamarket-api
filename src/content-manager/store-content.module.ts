import { Module } from '@nestjs/common';
import { AdminStoreContentController } from './store-content.controller';
import { PublicStoreContentController } from './public-store-content.controller';
import { StoreContentService } from './store-content.service';

@Module({
  controllers: [AdminStoreContentController, PublicStoreContentController],
  providers: [StoreContentService],
  exports: [StoreContentService],
})
export class StoreContentModule {}
