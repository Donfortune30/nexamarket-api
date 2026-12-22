import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
export class ModerateProductQuestionDto {
  @IsIn(['ANSWERED', 'HIDDEN'])
  status!: 'ANSWERED' | 'HIDDEN';
  @IsOptional() @IsString() @MaxLength(1000)
  note?: string;
}
