import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateAdminOrderCaseDto {
  @IsIn(['DELIVERY_EXCEPTION', 'CUSTOMER_DISPUTE', 'SELLER_ISSUE', 'CANCELLATION_REVIEW', 'OTHER'])
  caseType!: 'DELIVERY_EXCEPTION' | 'CUSTOMER_DISPUTE' | 'SELLER_ISSUE' | 'CANCELLATION_REVIEW' | 'OTHER';

  @IsIn(['LOW', 'NORMAL', 'HIGH', 'URGENT'])
  priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

  @IsString()
  @MinLength(8)
  @MaxLength(1000)
  summary!: string;
}
