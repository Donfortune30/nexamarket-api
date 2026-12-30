import { Module } from '@nestjs/common';
import { ProductImportsController } from './product-imports.controller';
import { ProductImportsService } from './product-imports.service';
import { CjSupplierController } from './cj-supplier.controller';
import { CjSupplierService } from './cj-supplier.service';
@Module({controllers:[ProductImportsController,CjSupplierController],providers:[ProductImportsService,CjSupplierService],exports:[CjSupplierService,ProductImportsService]})
export class ProductImportsModule {}