import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class VerifyPayoutAccountDto {
  @IsString()
  @Matches(/^\d{10}$/, { message: 'Enter a valid 10-digit Nigerian bank account number.' })
  accountNumber!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(20)
  @Matches(/^[A-Za-z0-9_-]+$/)
  bankCode!: string;
}
