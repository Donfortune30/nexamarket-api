import { Controller, Get, Param, Post } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { NexaMailAdminService } from './nexamail-admin.service';
@Controller('admin/integrations/nexamail')
@Roles(UserRole.ADMIN)
export class NexaMailAdminController {
 constructor(private readonly service: NexaMailAdminService) {}
 @Get('overview') overview() { return this.service.overview(); }
 @Get('health') health() { return this.service.health(); }
 @Post('messages/:id/retry') retry(@Param('id') id: string) { return this.service.retry(id); }
}
