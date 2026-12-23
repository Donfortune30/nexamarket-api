import { IsString, MaxLength, MinLength } from 'class-validator';

export class MarkPayoutPaidDto {
  @IsString()
  @MinLength(5)
  @MaxLength(120)
  externalReference!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  note!: string;
}
