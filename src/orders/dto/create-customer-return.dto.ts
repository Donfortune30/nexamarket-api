import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsString, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

class CustomerReturnItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  orderItemId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateCustomerReturnDto {
  @IsIn(['RETURN', 'EXCHANGE'])
  requestType!: 'RETURN' | 'EXCHANGE';

  @IsString()
  @MinLength(8)
  @MaxLength(1000)
  reason!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CustomerReturnItemDto)
  items!: CustomerReturnItemDto[];
}
