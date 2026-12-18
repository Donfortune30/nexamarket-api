import { IsIn } from 'class-validator';

export class UpdateVendorOrderStatusDto {
  @IsIn(['PROCESSING', 'SHIPPED', 'DELIVERED'])
  status!: 'PROCESSING' | 'SHIPPED' | 'DELIVERED';
}
