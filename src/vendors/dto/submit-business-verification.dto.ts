import { IsString, MaxLength, MinLength, Matches } from 'class-validator';

export class SubmitBusinessVerificationDto {
  @IsString() @MinLength(2) @MaxLength(160)
  legalBusinessName!: string;

  @IsString() @MinLength(5) @MaxLength(40)
  @Matches(/^[A-Za-z0-9/-]+$/)
  cacRegistrationNumber!: string;

  @IsString() @MinLength(8) @MaxLength(300)
  businessAddress!: string;

  @IsString() @MinLength(5) @MaxLength(500)
  documentPath!: string;
}
