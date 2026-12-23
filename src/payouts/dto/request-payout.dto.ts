import { IsString, Matches } from 'class-validator';

export class RequestPayoutDto {
  @IsString()
  @Matches(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/, {
    message: 'Enter a valid payout amount with no more than two decimal places.',
  })
  amount!: string;
}
