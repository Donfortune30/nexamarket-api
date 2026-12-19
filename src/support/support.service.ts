import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SupportTicketStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import { ReplySupportTicketDto } from './dto/reply-support-ticket.dto';

@Injectable()
export class SupportService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, role: UserRole, dto: CreateSupportTicketDto) {
    const subject = dto.subject.trim();
    const body = dto.message.trim();
    if (!subject || !body) throw new BadRequestException('A subject and message are required.');
    const ticket = await this.prisma.supportTicket.create({
      data: {
        userId, subject,
        messages: { create: { senderId: userId, senderRole: role, body } },
      },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    return { message: 'Your support request has been submitted.', ticket };
  }

  listMine(userId: string) {
    return this.prisma.supportTicket.findMany({
      where: { userId }, orderBy: { updatedAt: 'desc' },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
  }

  async customerReply(userId: string, ticketId: string, dto: ReplySupportTicketDto) {
    const body = dto.message.trim();
    if (!body) throw new BadRequestException('A reply message is required.');
    const current = await this.prisma.supportTicket.findFirst({
      where: { id: ticketId, userId },
      select: { id: true, status: true },
    });
    if (!current) throw new NotFoundException('Support ticket not found.');
    if (current.status === SupportTicketStatus.CLOSED) {
      throw new ConflictException('This ticket is closed. Create a new request for further help.');
    }
    const ticket = await this.prisma.$transaction(async tx => {
      const changed = await tx.supportTicket.updateMany({
        where: { id: ticketId, userId, status: current.status },
        data: { status: SupportTicketStatus.IN_PROGRESS },
      });
      if (changed.count !== 1) throw new ConflictException('This ticket changed while you were replying. Refresh and try again.');
      await tx.supportMessage.create({
        data: { ticketId, senderId: userId, senderRole: UserRole.CUSTOMER, body },
      });
      return tx.supportTicket.findUniqueOrThrow({
        where: { id: ticketId },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { message: 'Your reply has been sent.', ticket };
  }

  async listAdmin(status?: string, query?: string, pageValue?: string) {
    const allowed = Object.values(SupportTicketStatus);
    if (status && status !== 'ALL' && !allowed.includes(status as SupportTicketStatus)) {
      throw new BadRequestException('Invalid support ticket status.');
    }
    const parsed = Number(pageValue ?? 1);
    const page = Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, 100000) : 1;
    const limit = 25;
    const term = query?.trim().slice(0, 100);
    const where: Prisma.SupportTicketWhereInput = {
      ...(status && status !== 'ALL' ? { status: status as SupportTicketStatus } : {}),
      ...(term ? { OR: [
        { subject: { contains: term, mode: 'insensitive' } },
        { user: { email: { contains: term, mode: 'insensitive' } } },
        { user: { firstName: { contains: term, mode: 'insensitive' } } },
        { user: { lastName: { contains: term, mode: 'insensitive' } } },
      ] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.supportTicket.findMany({
        where, orderBy: [{ updatedAt: 'desc' }], skip: (page - 1) * limit, take: limit,
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
          messages: { orderBy: { createdAt: 'asc' } },
        },
      }),
      this.prisma.supportTicket.count({ where }),
    ]);
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async reply(adminId: string, ticketId: string, dto: ReplySupportTicketDto) {
    const body = dto.message.trim();
    if (!body) throw new BadRequestException('A reply message is required.');
    const current = await this.prisma.supportTicket.findUnique({
      where: { id: ticketId }, select: { id: true, userId: true, status: true },
    });
    if (!current) throw new NotFoundException('Support ticket not found.');
    if (current.status === SupportTicketStatus.CLOSED) {
      throw new ConflictException('This ticket is closed. Reopen it before replying.');
    }
    const nextStatus = dto.status ?? SupportTicketStatus.IN_PROGRESS;
    const ticket = await this.prisma.$transaction(async tx => {
      const changed = await tx.supportTicket.updateMany({
        where: { id: ticketId, status: current.status },
        data: { status: nextStatus },
      });
      if (changed.count !== 1) throw new ConflictException('This ticket changed while you were replying. Refresh and try again.');
      await tx.supportMessage.create({
        data: { ticketId, senderId: adminId, senderRole: UserRole.ADMIN, body },
      });
      await tx.notification.create({
        data: {
          userId: current.userId, type: 'SUPPORT_REPLY', title: 'Support replied to your request',
          message: 'A marketplace support administrator has replied to your ticket: ' + body.slice(0, 180),
          href: '/account/support',
        },
      });
      return tx.supportTicket.findUniqueOrThrow({
        where: { id: ticketId },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
          messages: { orderBy: { createdAt: 'asc' } },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { message: 'Support reply sent.', ticket };
  }
}
