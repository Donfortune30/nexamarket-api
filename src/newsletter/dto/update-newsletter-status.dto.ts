import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateNewsletterStatusDto {
  @IsIn(['UNSUBSCRIBED'])
  status!: 'UNSUBSCRIBED';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
