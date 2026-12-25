import { IsString, MaxLength, MinLength } from 'class-validator';

export class RespondVendorOrderCaseDto {
  @IsString()
  @MinLength(8)
  @MaxLength(2000)
  message!: string;
}
