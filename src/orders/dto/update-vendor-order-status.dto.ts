import { IsDateString, IsIn, IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';

export class UpdateVendorOrderStatusDto {
  @IsIn(['PROCESSING', 'SHIPPED', 'DELIVERED'])
  status!: 'PROCESSING' | 'SHIPPED' | 'DELIVERED';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  carrierName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  trackingNumber?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  trackingUrl?: string;

  @IsOptional()
  @IsDateString()
  estimatedDeliveryAt?: string;
}
