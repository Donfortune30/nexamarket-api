import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, IsIn, Length, Max, Min } from 'class-validator';

export class SaveShippingRateDto {
  @IsString() @Length(2, 80) country!: string;
  @IsString() @Length(2, 100) state!: string;
  @IsOptional() @IsString() @Length(1, 100) city?: string;
  @IsString() @Length(2, 80) methodName!: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) fee!: number;
  @IsOptional() @IsString() @Length(3, 3) @IsIn(['NGN']) currency?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(60) minDeliveryDays?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) maxDeliveryDays?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
