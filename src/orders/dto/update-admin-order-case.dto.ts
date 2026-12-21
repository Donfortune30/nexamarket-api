import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateAdminOrderCaseDto {
  @IsOptional()
  @IsIn(['OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED'])
  status?: 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'CLOSED';

  @IsOptional()
  @IsIn(['LOW', 'NORMAL', 'HIGH', 'URGENT'])
  priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  note?: string;

  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(2000)
  resolution?: string;
}
