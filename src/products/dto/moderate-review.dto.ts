import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class ModerateReviewDto {
  @IsIn(['APPROVED', 'HIDDEN'])
  status!: 'APPROVED' | 'HIDDEN';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
