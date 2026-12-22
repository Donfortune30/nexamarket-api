import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
export class CreateProductQuestionDto {
  @IsString() @IsNotEmpty() @MaxLength(2000)
  question!: string;
}
