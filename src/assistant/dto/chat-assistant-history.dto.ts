import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export class ChatAssistantHistoryDto {
  @IsIn(['user', 'model'])
  role!: 'user' | 'model';

  @IsString()
  @MinLength(1)
  @MaxLength(1200)
  text!: string;
}
