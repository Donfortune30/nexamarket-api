import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class ManageCustomerStatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED'])
  status!: 'ACTIVE' | 'SUSPENDED';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}