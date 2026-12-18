import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/decorators/public.decorator';

@Controller('health')
export class HealthController {
  @Public()
  @Get()
  getHealth() { return { status: 'ok', service: 'nexamarket-api', version: '0.1.0' }; }
}
