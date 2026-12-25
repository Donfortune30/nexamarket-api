import { IsBoolean, IsEmail, IsOptional, IsString, IsStrongPassword, MaxLength, MinLength, Matches } from 'class-validator';

export class RegisterDto {
  @IsEmail() email!: string;
  @IsString() @IsStrongPassword({ minLength: 10, minLowercase: 1, minUppercase: 1, minNumbers: 1, minSymbols: 1 })
  @MaxLength(72) password!: string;
  @IsBoolean() acceptTerms!: boolean;
  @IsBoolean() acceptPrivacy!: boolean;
  @IsString() @MinLength(1) @MaxLength(80) firstName!: string;
  @IsString() @MinLength(1) @MaxLength(80) lastName!: string;
  @IsOptional() @IsString() @MaxLength(24) @Matches(/^[A-Za-z0-9_-]+$/) referralCode?: string;
}
