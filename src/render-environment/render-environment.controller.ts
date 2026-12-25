import { Body, Controller, Delete, Get, Param, Post, Put, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { RenderEnvironmentService } from './render-environment.service';

@Controller('admin/integrations/render')
@Roles(UserRole.ADMIN)
export class RenderEnvironmentController {
  constructor(private readonly render: RenderEnvironmentService) {}

  @Get('status') status() { return this.render.status(); }

  @Put('connection')
  connect(@Req() req: { user: { id: string } }, @Body() body: { apiKey?: string }) {
    return this.render.connect(body?.apiKey ?? '', req.user.id);
  }

  @Delete('connection')
  disconnect(@Req() req: { user: { id: string } }) { return this.render.disconnect(req.user.id); }

  @Get('services') services() { return this.render.listServices(); }

  @Put('services/:serviceId/env-vars/:key')
  setVariable(
    @Req() req: { user: { id: string } },
    @Param('serviceId') serviceId: string,
    @Param('key') key: string,
    @Body() body: { value?: string; deploy?: boolean },
  ) {
    return this.render.setVariable(serviceId, key, body?.value ?? '', req.user.id, body?.deploy === true);
  }

  @Delete('services/:serviceId/env-vars/:key')
  deleteVariable(@Req() req: { user: { id: string } }, @Param('serviceId') serviceId: string, @Param('key') key: string) {
    return this.render.deleteVariable(serviceId, key, req.user.id);
  }

  @Post('services/:serviceId/deploy')
  deploy(@Req() req: { user: { id: string } }, @Param('serviceId') serviceId: string) {
    return this.render.deploy(serviceId, req.user.id);
  }
}
