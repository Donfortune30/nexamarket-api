import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateVendorReturnDto {
  @IsIn(['APPROVED', 'REJECTED', 'RECEIVED'])
  status!: 'APPROVED' | 'REJECTED' | 'RECEIVED';

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  response?: string;
}
