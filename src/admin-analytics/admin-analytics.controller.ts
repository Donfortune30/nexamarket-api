import { Controller, Get, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { AdminAnalyticsService } from './admin-analytics.service';

@Controller('admin/reports')
export class AdminAnalyticsController {
  constructor(private readonly analytics: AdminAnalyticsService) {}

  @Get('summary')
  @Roles(UserRole.ADMIN)
  getSummary(@Query() query: { from?: string; to?: string; currency?: string }) {
    return this.analytics.getSummary(query);
  }
}
