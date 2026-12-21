import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
export class UpdateCategoryDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80)
  name?: string;
  @IsOptional() @IsString() @MaxLength(64)
  parentId?: string | null;
}
