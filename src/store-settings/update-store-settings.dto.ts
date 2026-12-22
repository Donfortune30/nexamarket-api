import { IsEmail, IsOptional, IsString, IsUrl, IsNumber, Min, Max, MaxLength, MinLength } from 'class-validator';

export class UpdateStoreSettingsDto {
  @IsString() @MinLength(2) @MaxLength(100) storeName!: string;
  @IsString() @MaxLength(120) tagline!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @IsEmail() @MaxLength(254) supportEmail?: string | null;
  @IsOptional() @IsString() @MaxLength(40) supportPhone?: string | null;
  @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(2048) logoUrl?: string | null;
  @IsOptional() @IsString() @MaxLength(240) announcement?: string | null;
  @IsOptional() @IsString() @MaxLength(100) bankName?: string | null;
  @IsOptional() @IsString() @MaxLength(120) bankAccountName?: string | null;
  @IsOptional() @IsString() @MaxLength(20) bankAccountNumber?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) bankTransferInstructions?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) platformCommissionPercent?: number | null;
}
