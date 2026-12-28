import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import { ReplySupportTicketDto } from './dto/reply-support-ticket.dto';
import { SupportService } from './support.service';

@Controller('support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post('tickets')
  @Roles(UserRole.CUSTOMER)
  create(@Req() req: { user: { id: string; role: UserRole } }, @Body() dto: CreateSupportTicketDto) {
    return this.support.create(req.user.id, req.user.role, dto);
  }

  @Get('tickets')
  @Roles(UserRole.CUSTOMER)
  mine(@Req() req: { user: { id: string } }) { return this.support.listMine(req.user.id); }

  @Post('tickets/:id/reply')
  @Roles(UserRole.CUSTOMER)
  customerReply(@Req() req: { user: { id: string } }, @Param('id') id: string, @Body() dto: ReplySupportTicketDto) {
    return this.support.customerReply(req.user.id, id, dto);
  }

  @Get('vendor/tickets')
  @Roles(UserRole.VENDOR)
  vendorList(@Req() req: { user: { id: string } }) {
    return this.support.listVendor(req.user.id);
  }

  @Post('vendor/tickets/:id/reply')
  @Roles(UserRole.VENDOR)
  vendorReply(@Req() req: { user: { id: string } }, @Param('id') id: string, @Body() dto: ReplySupportTicketDto) {
    return this.support.vendorReply(req.user.id, id, dto);
  }

  @Get('admin/tickets')
  @Roles(UserRole.ADMIN)
  adminList(@Query('status') status?: string, @Query('q') query?: string, @Query('page') page?: string) {
    return this.support.listAdmin(status, query, page);
  }

  @Post('admin/tickets/:id/reply')
  @Roles(UserRole.ADMIN)
  reply(@Req() req: { user: { id: string } }, @Param('id') id: string, @Body() dto: ReplySupportTicketDto) {
    return this.support.reply(req.user.id, id, dto);
  }
}
