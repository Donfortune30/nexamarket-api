import { Body, Controller, Delete, Get, Param, Post, Put, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { NexaApiGatewayService } from './nexa-api-gateway.service';
import { NexaWebhookDeliveryService } from './nexa-webhook-delivery.service';

@Controller('admin/api-gateway')
@Roles(UserRole.ADMIN)
export class NexaApiGatewayController {
  constructor(private readonly gateway: NexaApiGatewayService, private readonly deliveries: NexaWebhookDeliveryService) {}
  @Get('overview') overview() { return this.gateway.overview(); }
  @Get('keys') keys() { return this.gateway.listKeys(); }
  @Post('keys') createKey(@Body() body: any, @Req() req: { user?: { id?: string } }) { return this.gateway.createKey(body, req.user?.id ?? 'admin'); }
  @Post('keys/:id/rotate') rotateKey(@Param('id') id: string) { return this.gateway.rotateKey(id); }
  @Post('keys/:id/revoke') revokeKey(@Param('id') id: string) { return this.gateway.revokeKey(id); }
  @Get('webhooks') webhooks() { return this.gateway.listWebhooks(); }
  @Post('webhooks') createWebhook(@Body() body: any, @Req() req: { user?: { id?: string } }) { return this.gateway.saveWebhook(body, req.user?.id ?? 'admin'); }
  @Put('webhooks/:id') updateWebhook(@Param('id') id: string, @Body() body: any, @Req() req: { user?: { id?: string } }) { return this.gateway.saveWebhook({ ...body, id }, req.user?.id ?? 'admin'); }
  @Delete('webhooks/:id') deleteWebhook(@Param('id') id: string) { return this.gateway.deleteWebhook(id); }
  @Post('webhooks/:id/test') testWebhook(@Param('id') id: string) { return this.deliveries.enqueueTest(id); }
  @Get('webhook-deliveries') deliveriesList() { return this.deliveries.listDeliveries(); }
  @Get('webhook-outbox/overview') outboxOverview() { return this.deliveries.outboxOverview(); }
  @Get('webhook-outbox') outboxEvents() { return this.deliveries.listOutboxEvents(); }
  @Post('webhook-outbox/:id/retry') retryOutboxEvent(@Param('id') id: string) { return this.deliveries.retryOutboxEvent(id); }
  @Get('webhooks/:id/deliveries') webhookDeliveries(@Param('id') id: string) { return this.deliveries.listDeliveries(id); }
  @Post('webhook-deliveries/:id/retry') retryDelivery(@Param('id') id: string) { return this.deliveries.retryDelivery(id); }
}
