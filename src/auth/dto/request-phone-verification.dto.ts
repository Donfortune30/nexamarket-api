import { IsString, Matches, MaxLength } from 'class-validator';

export class RequestPhoneVerificationDto {
  @IsString()
  @MaxLength(16)
  @Matches(/^\+[1-9]\d{7,14}$/)
  phone!: string;
}
