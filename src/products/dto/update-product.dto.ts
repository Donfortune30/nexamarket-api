import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateProductDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(140)
  name?: string;

  @IsOptional() @IsString() @MaxLength(4000)
  description?: string;

  @IsOptional() @IsString()
  categoryId?: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999999999999.99)
  price?: number;

  @IsOptional() @IsInt() @Min(0) @Max(10000000)
  stock?: number;

  @IsOptional() @IsArray() @ArrayMinSize(3) @ArrayMaxSize(6) @IsUrl({}, { each: true })
  images?: string[];

  @IsOptional() @IsIn(['DRAFT', 'ACTIVE'])
  status?: 'DRAFT' | 'ACTIVE';

  @IsOptional() @IsIn(['STANDARD', 'NEW_ARRIVAL', 'SPECIAL_OFFER'])
  displaySection?: 'STANDARD' | 'NEW_ARRIVAL' | 'SPECIAL_OFFER';

  @IsOptional() @IsDateString()
  publishAt?: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999999999999.99)
  promotionPrice?: number | null;

  @IsOptional() @IsDateString()
  promotionStartsAt?: string | null;

  @IsOptional() @IsDateString()
  promotionEndsAt?: string | null;
}
