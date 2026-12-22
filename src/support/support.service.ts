import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SupportTicketStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import { ReplySupportTicketDto } from './dto/reply-support-ticket.dto';

@Injectable()
export class SupportService {
  constructor(private readonly prisma: PrismaService) {}

  private validatePrivateMessage(body: string) {
    if (body.length > 4000) throw new BadRequestException('Messages must be 4,000 characters or fewer.');
    const privateContact = /(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:https?:\/\/|www\.)\S+|(?:\+?\d[\d\s().-]{7,}\d))/i;
    if (privateContact.test(body)) throw new BadRequestException('For your security, do not share phone numbers, email addresses, or external links in seller conversations. Use the order conversation instead.');
  }

  async create(userId: string, role: UserRole, dto: CreateSupportTicketDto) {
    const subject = dto.subject.trim();
    const body = dto.message.trim();
    if (!subject || !body) throw new BadRequestException('A subject and message are required.');
    if (dto.vendorOrderId) {
      if (role !== UserRole.CUSTOMER) throw new BadRequestException('Only customers can open seller conversations.');
      this.validatePrivateMessage(body);
      const vendorOrder = await this.prisma.vendorOrder.findFirst({
        where: { id: dto.vendorOrderId, order: { customerId: userId }, vendor: { status: 'APPROVED' } },
        select: { id: true, vendorId: true, vendor: { select: { ownerId: true, name: true } }, order: { select: { orderNumber: true } } },
      });
      if (!vendorOrder) throw new NotFoundException('Eligible seller order not found.');
      if (await this.prisma.supportTicket.findUnique({ where: { vendorOrderId: vendorOrder.id }, select: { id: true } })) throw new ConflictException('A conversation already exists for this seller order. Open the existing conversation.');
      const ticket = await this.prisma.supportTicket.create({
        data: { userId, vendorId: vendorOrder.vendorId, vendorOrderId: vendorOrder.id, subject, messages: { create: { senderId: userId, senderRole: role, body } } },
        include: { messages: { orderBy: { createdAt: 'asc' } }, vendor: { select: { id: true, name: true } }, vendorOrder: { select: { id: true, status: true, order: { select: { orderNumber: true } } } } },
      });
      await this.prisma.notification.create({ data: { userId: vendorOrder.vendor.ownerId, type: 'SELLER_SUPPORT_NEW', title: 'Customer needs help with an order', message: 'A customer opened a conversation about order ' + vendorOrder.order.orderNumber + '.', href: '/vendor/orders' } });
      return { message: 'Your message has been sent to the seller.', ticket };
    }
    const ticket = await this.prisma.supportTicket.create({ data: { userId, subject, messages: { create: { senderId: userId, senderRole: role, body } } }, include: { messages: { orderBy: { createdAt: 'asc' } } } });
    return { message: 'Your support request has been submitted.', ticket };
  }

  listMine(userId: string) {
    return this.prisma.supportTicket.findMany({
      where: { userId }, orderBy: { updatedAt: 'desc' },
      include: { messages: { orderBy: { createdAt: 'asc' } }, vendor: { select: { id: true, name: true } }, vendorOrder: { select: { id: true, status: true, order: { select: { orderNumber: true } } } } },
    });
  }

  async customerReply(userId: string, ticketId: string, dto: ReplySupportTicketDto) {
    const body = dto.message.trim();
    if (!body) throw new BadRequestException('A reply message is required.');
    const current = await this.prisma.supportTicket.findFirst({ where: { id: ticketId, userId }, select: { id: true, status: true, vendorId: true, vendor: { select: { ownerId: true } }, vendorOrder: { select: { order: { select: { orderNumber: true } } } } } });
    if (!current) throw new NotFoundException('Support ticket not found.');
    if (current.status === SupportTicketStatus.CLOSED) throw new ConflictException('This ticket is closed. Create a new request for further help.');
    if (current.vendorId) this.validatePrivateMessage(body);
    const ticket = await this.prisma.$transaction(async tx => {
      const changed = await tx.supportTicket.updateMany({ where: { id: ticketId, userId, status: current.status }, data: { status: SupportTicketStatus.IN_PROGRESS } });
      if (changed.count !== 1) throw new ConflictException('This ticket changed while you were replying. Refresh and try again.');
      await tx.supportMessage.create({ data: { ticketId, senderId: userId, senderRole: UserRole.CUSTOMER, body } });
      if (current.vendor?.ownerId) await tx.notification.create({ data: { userId: current.vendor.ownerId, type: 'SELLER_SUPPORT_MESSAGE', title: 'Customer replied to an order conversation', message: 'A customer sent a new message about order ' + (current.vendorOrder?.order.orderNumber ?? '') + '.', href: '/vendor/orders' } });
      return tx.supportTicket.findUniqueOrThrow({ where: { id: ticketId }, include: { messages: { orderBy: { createdAt: 'asc' } }, vendor: { select: { id: true, name: true } }, vendorOrder: { select: { id: true, status: true, order: { select: { orderNumber: true } } } } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { message: 'Your reply has been sent.', ticket };
  }

  async listVendor(ownerId: string) {
    const vendor = await this.prisma.vendor.findUnique({ where: { ownerId }, select: { id: true } });
    if (!vendor) throw new NotFoundException('Seller account not found.');
    const items = await this.prisma.supportTicket.findMany({
      where: { vendorId: vendor.id }, orderBy: { updatedAt: 'desc' }, take: 50,
      include: { user: { select: { id: true, firstName: true, lastName: true } }, vendorOrder: { select: { id: true, status: true, order: { select: { orderNumber: true } } } }, messages: { orderBy: { createdAt: 'asc' } } },
    });
    return { items };
  }

  async vendorReply(ownerId: string, ticketId: string, dto: ReplySupportTicketDto) {
    const body = dto.message.trim();
    if (!body) throw new BadRequestException('A reply message is required.');
    this.validatePrivateMessage(body);
    const vendor = await this.prisma.vendor.findUnique({ where: { ownerId }, select: { id: true } });
    if (!vendor) throw new NotFoundException('Seller account not found.');
    const current = await this.prisma.supportTicket.findFirst({ where: { id: ticketId, vendorId: vendor.id }, select: { id: true, userId: true, status: true } });
    if (!current) throw new NotFoundException('Seller conversation not found.');
    if (current.status === SupportTicketStatus.CLOSED) throw new ConflictException('This conversation is closed.');
    const ticket = await this.prisma.$transaction(async tx => {
      const changed = await tx.supportTicket.updateMany({ where: { id: ticketId, vendorId: vendor.id, status: current.status }, data: { status: SupportTicketStatus.IN_PROGRESS } });
      if (changed.count !== 1) throw new ConflictException('This conversation changed. Refresh and try again.');
      await tx.supportMessage.create({ data: { ticketId, senderId: ownerId, senderRole: UserRole.VENDOR, body } });
      await tx.notification.create({ data: { userId: current.userId, type: 'SELLER_SUPPORT_REPLY', title: 'Seller replied to your order question', message: 'The seller has replied in your private order conversation.', href: '/support' } });
      return tx.supportTicket.findUniqueOrThrow({ where: { id: ticketId }, include: { messages: { orderBy: { createdAt: 'asc' } }, vendor: { select: { id: true, name: true } }, vendorOrder: { select: { id: true, status: true, order: { select: { orderNumber: true } } } } } });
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
