import { IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateCustomerProfileDto {
  @IsString() @MinLength(1) @MaxLength(80)
  firstName!: string;

  @IsString() @MinLength(1) @MaxLength(80)
  lastName!: string;
}
