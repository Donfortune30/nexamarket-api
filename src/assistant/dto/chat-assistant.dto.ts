import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { ChatAssistantHistoryDto } from './chat-assistant-history.dto';

export class ChatAssistantDto {
  @IsString()
  @MinLength(2)
  @MaxLength(1200)
  message!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => ChatAssistantHistoryDto)
  history?: ChatAssistantHistoryDto[];
}
