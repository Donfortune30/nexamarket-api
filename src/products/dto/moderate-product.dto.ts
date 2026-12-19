import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class ModerateProductDto {
  @IsIn(['ACTIVE', 'ARCHIVED'])
  status!: 'ACTIVE' | 'ARCHIVED';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}