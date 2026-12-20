import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateNewsletterStatusDto {
  @IsIn(['SUBSCRIBED', 'UNSUBSCRIBED'])
  status!: 'SUBSCRIBED' | 'UNSUBSCRIBED';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
