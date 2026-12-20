import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { NewsletterService } from './newsletter.service';
import { SubscribeNewsletterDto } from './dto/subscribe-newsletter.dto';
import { UpdateNewsletterStatusDto } from './dto/update-newsletter-status.dto';

@Controller('newsletter')
export class NewsletterController {
  constructor(private readonly newsletter: NewsletterService) {}

  @Post('subscribe')
  @Public()
  subscribe(@Body() dto: SubscribeNewsletterDto) {
    return this.newsletter.subscribe(dto);
  }

  @Get('admin/subscriptions')
  @Roles(UserRole.ADMIN)
  list(@Query('q') query?: string, @Query('status') status?: string, @Query('page') page?: string) {
    return this.newsletter.list(query, status, page);
  }

  @Patch('admin/subscriptions/:id/status')
  @Roles(UserRole.ADMIN)
  updateStatus(@Req() request: { user: { id: string } }, @Param('id') id: string, @Body() dto: UpdateNewsletterStatusDto) {
    return this.newsletter.updateStatus(request.user.id, id, dto);
  }

  @Delete('admin/subscriptions/:id')
  @Roles(UserRole.ADMIN)
  remove(@Req() request: { user: { id: string } }, @Param('id') id: string) {
    return this.newsletter.remove(request.user.id, id);
  }
}
