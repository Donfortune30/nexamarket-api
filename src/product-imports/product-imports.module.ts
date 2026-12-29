import { Module } from '@nestjs/common';
import { ProductImportsController } from './product-imports.controller';
import { ProductImportsService } from './product-imports.service';
@Module({controllers:[ProductImportsController],providers:[ProductImportsService]})
export class ProductImportsModule {}