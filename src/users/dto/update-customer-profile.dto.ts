import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class UpdateCustomerProfileDto {
  @IsString() @MinLength(1) @MaxLength(80)
  firstName!: string;

  @IsString() @MinLength(1) @MaxLength(80)
  lastName!: string;

  @IsOptional()
  @IsString()
  @Matches(/^$|^\\+?[0-9][0-9\\s()-]{7,19}$/)
  phone?: string | null;
}
