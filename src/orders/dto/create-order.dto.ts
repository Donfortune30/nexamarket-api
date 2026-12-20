import { Type } from 'class-transformer';
import { IsDefined, IsIn, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';

export class ShippingAddressDto {
  @IsString()
  @MaxLength(100)
  fullName!: string;

  @IsString()
  @MaxLength(30)
  phone!: string;

  @IsString()
  @MaxLength(200)
  addressLine1!: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  addressLine2?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  deliveryInstructions?: string;

  @IsString()
  @MaxLength(100)
  city!: string;

  @IsString()
  @MaxLength(100)
  state!: string;

  @IsString()
  @MaxLength(80)
  country!: string;
}

export class CreateOrderDto {
  @IsOptional()
  @IsIn(['PAYSTACK', 'BANK_TRANSFER', 'CASH_ON_DELIVERY'])
  paymentMethod?: 'PAYSTACK' | 'BANK_TRANSFER' | 'CASH_ON_DELIVERY';
  @IsOptional()
  @IsString()
  @MaxLength(100)
  addressId?: string;

  @IsDefined()
  @ValidateNested()
  @Type(() => ShippingAddressDto)
  shippingAddress!: ShippingAddressDto;
}
