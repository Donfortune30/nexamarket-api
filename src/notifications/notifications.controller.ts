import { Controller, Delete, Get, Param, Patch, Req } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
type AuthenticatedRequest = { user: { id: string } };

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}
  @Get() async list(@Req() req: AuthenticatedRequest) {
    const [items, unreadCount] = await this.prisma.$transaction([
      this.prisma.notification.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.notification.count({ where: { userId: req.user.id, readAt: null } }),
    ]);
    return { items, unreadCount };
  }
  @Patch('read-all') async readAll(@Req() req: AuthenticatedRequest) {
    const result = await this.prisma.notification.updateMany({ where: { userId: req.user.id, readAt: null }, data: { readAt: new Date() } });
    return { updated: result.count };
  }
  @Patch(':id/read') async readOne(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const result = await this.prisma.notification.updateMany({ where: { id, userId: req.user.id, readAt: null }, data: { readAt: new Date() } });
    return { updated: result.count };
  }
  @Delete() async deleteAll(@Req() req: AuthenticatedRequest) {
    const result = await this.prisma.notification.deleteMany({ where: { userId: req.user.id } });
    return { deleted: result.count };
  }
  @Delete(':id') async deleteOne(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const result = await this.prisma.notification.deleteMany({ where: { id, userId: req.user.id } });
    return { deleted: result.count };
  }
}
