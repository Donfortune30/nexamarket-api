import { IsIn, IsOptional, Matches } from 'class-validator';

export class UpdatePreferencesDto {
  @IsOptional()
  @IsIn(['en', 'fr', 'es', 'pt', 'de', 'ar', 'zh', 'hi', 'sw', 'ha', 'yo', 'ig'])
  language?: string;

  @IsOptional()
  @Matches(/^[A-Z]{3}$/)
  currency?: string;
}
