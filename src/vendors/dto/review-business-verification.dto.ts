import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class ReviewBusinessVerificationDto {
  @IsIn(['VERIFIED', 'NEEDS_CORRECTION', 'REJECTED'])
  status!: 'VERIFIED' | 'NEEDS_CORRECTION' | 'REJECTED';

  @IsOptional() @IsString() @MaxLength(1000)
  reviewNote?: string;
}
