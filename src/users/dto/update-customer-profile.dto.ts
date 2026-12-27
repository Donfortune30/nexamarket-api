import { IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';

export class UpdateCustomerProfileDto {
  @IsString() @MinLength(1) @MaxLength(80)
  firstName!: string;

  @IsString() @MinLength(1) @MaxLength(80)
  lastName!: string;

  @IsOptional() @IsString() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(600)
  avatarUrl?: string | null;
}
