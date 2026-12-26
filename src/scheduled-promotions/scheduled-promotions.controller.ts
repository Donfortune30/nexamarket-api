import { Controller, Headers, Post, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { Public } from '../auth/decorators/public.decorator';
import { ScheduledPromotionsService } from './scheduled-promotions.service';

@Controller('internal/scheduled-promotions')
export class ScheduledPromotionsController {
  constructor(private readonly promotions: ScheduledPromotionsService) {}

  @Public()
  @Post('run')
  async run(@Headers('x-nexa-scheduler-secret') suppliedSecret?: string) {
    const expectedSecret = process.env.SCHEDULED_PROMOTIONS_SECRET;
    if (!expectedSecret || !suppliedSecret) throw new UnauthorizedException('Scheduler authentication failed.');
    const supplied = Buffer.from(suppliedSecret);
    const expected = Buffer.from(expectedSecret);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new UnauthorizedException('Scheduler authentication failed.');
    }
    return this.promotions.processDuePromotions();
  }
}
