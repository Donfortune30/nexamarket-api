import { Body, Controller, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { ChatAssistantDto } from './dto/chat-assistant.dto';
import { AssistantService } from './assistant.service';

@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Post('chat')
  @Roles(UserRole.CUSTOMER, UserRole.VENDOR)
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  chat(@Req() request: { user: { id: string; role: UserRole } }, @Body() dto: ChatAssistantDto) {
    return this.assistant.reply(request.user, dto.message, dto.history ?? []);
  }
}
