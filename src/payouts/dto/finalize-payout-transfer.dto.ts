import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class FinalizePayoutTransferDto {
  @IsString()
  @MinLength(4)
  @MaxLength(10)
  @Matches(/^\d+$/)
  otp!: string;
}
