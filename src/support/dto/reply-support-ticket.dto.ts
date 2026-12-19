import { IsIn, IsOptional, IsString, IsNotEmpty, MaxLength } from 'class-validator';

export class ReplySupportTicketDto {
  @IsString() @IsNotEmpty() @MaxLength(5000)
  message!: string;
  @IsOptional() @IsIn(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'])
  status?: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
}
