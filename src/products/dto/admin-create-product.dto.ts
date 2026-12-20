import { IsString, MinLength } from 'class-validator';
import { CreateProductDto } from './create-product.dto';

export class AdminCreateProductDto extends CreateProductDto {
  @IsString() @MinLength(1)
  vendorId!: string;
}
