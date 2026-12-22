import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
export class AnswerProductQuestionDto {
  @IsString() @IsNotEmpty() @MaxLength(2000)
  answer!: string;
}
