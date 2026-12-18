import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class AddressDto {
  @IsOptional() @IsString() @MaxLength(40) label?: string;
  @IsString() @MinLength(2) @MaxLength(100) fullName!: string;
  @IsString() @MinLength(7) @MaxLength(24) phone!: string;
  @IsString() @MinLength(5) @MaxLength(180) addressLine1!: string;
  @IsOptional() @IsString() @MaxLength(180) addressLine2?: string;
  @IsString() @MinLength(2) @MaxLength(80) city!: string;
  @IsString() @MinLength(2) @MaxLength(80) state!: string;
  @IsOptional() @IsString() @MaxLength(20) postalCode?: string;
  @IsOptional() @IsString() @MaxLength(80) country?: string;
  @IsOptional() @IsString() @MaxLength(300) deliveryInstructions?: string;
  @IsOptional() @IsBoolean() isDefault?: boolean;
}
