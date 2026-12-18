import {
  Equals,
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class ApplyVendorDto {
  @IsString() @MinLength(2) @MaxLength(100)
  storeName!: string;

  @IsOptional() @IsString() @MaxLength(1000)
  description?: string;

  @IsString() @MinLength(2) @MaxLength(60)
  businessType!: string;

  @IsString() @MinLength(8) @MaxLength(300)
  businessAddress!: string;

  @IsString() @Matches(/^\+?[0-9][0-9\s()-]{7,19}$/)
  contactPhone!: string;

  @IsEmail() @MaxLength(254)
  contactEmail!: string;

  @IsBoolean() @Equals(true)
  acceptTerms!: boolean;
}
