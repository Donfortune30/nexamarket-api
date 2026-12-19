import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class ManageVendorStatusDto {
  @IsIn(['APPROVED', 'SUSPENDED'])
  status!: 'APPROVED' | 'SUSPENDED';

  @IsOptional() @IsString() @MaxLength(1000)
  reviewNote?: string;
}
