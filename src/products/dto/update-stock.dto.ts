import { IsInt, Max, Min } from 'class-validator';

export class UpdateStockDto {
  @IsInt() @Min(0) @Max(10000000)
  stock!: number;
}
