import { IsIn, IsOptional } from 'class-validator';

export class UpdatePreferencesDto {
  @IsOptional()
  @IsIn(['en', 'fr', 'es', 'pt', 'de', 'ar', 'zh', 'hi', 'sw', 'ha', 'yo', 'ig'])
  language?: string;

  @IsOptional()
  @IsIn(['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR', 'CAD'])
  currency?: string;
}
