import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateAdminReturnDto {
  @IsIn(['APPROVED', 'REJECTED', 'IN_TRANSIT', 'RECEIVED', 'EXCHANGE_COMPLETED', 'CLOSED'])
  status!: 'APPROVED' | 'REJECTED' | 'IN_TRANSIT' | 'RECEIVED' | 'EXCHANGE_COMPLETED' | 'CLOSED';

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  note?: string;
}
