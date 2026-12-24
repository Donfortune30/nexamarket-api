import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateCustomerOrderCaseDto {
  @IsIn(['CUSTOMER_DISPUTE', 'DELIVERY_EXCEPTION'])
  caseType!: 'CUSTOMER_DISPUTE' | 'DELIVERY_EXCEPTION';

  @IsString()
  @MinLength(8)
  @MaxLength(1000)
  summary!: string;
}
