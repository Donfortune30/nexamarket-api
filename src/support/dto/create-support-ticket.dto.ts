import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateSupportTicketDto {
  @IsString() @IsNotEmpty() @MaxLength(120)
  subject!: string;
  @IsString() @IsNotEmpty() @MaxLength(5000)
  message!: string;
}
