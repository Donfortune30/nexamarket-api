import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateSupportTicketDto {
  @IsString() @IsNotEmpty() @MaxLength(120)
  subject!: string;
  @IsString() @IsNotEmpty() @MaxLength(5000)
  message!: string;
  @IsOptional() @IsString() @MaxLength(64)
  vendorOrderId?: string;
}
