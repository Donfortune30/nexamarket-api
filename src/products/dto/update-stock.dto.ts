import { IsInt, IsOptional, IsString, Max, Min, MaxLength, MinLength } from 'class-validator';

export class UpdateStockDto {
  @IsInt() @Min(0) @Max(10000000)
  stock!: number;

  @IsOptional() @IsString() @MinLength(3) @MaxLength(500)
  reason?: string;
}
