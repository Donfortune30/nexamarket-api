import { IsString, IsStrongPassword, MaxLength, MinLength } from 'class-validator';
export class ConfirmPasswordResetDto {
  @IsString() @MinLength(40) @MaxLength(128) token!: string;
  @IsString() @IsStrongPassword({ minLength: 10, minLowercase: 1, minUppercase: 1, minNumbers: 1, minSymbols: 1 }) @MaxLength(72) password!: string;
}
