import { IsIn, IsOptional } from 'class-validator';

export class UpdatePreferencesDto {
  @IsOptional()
  @IsIn(['en', 'ha', 'yo', 'ig', 'fr'])
  language?: string;

  @IsOptional()
  @IsIn(['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR', 'CAD'])
  currency?: string;
}
