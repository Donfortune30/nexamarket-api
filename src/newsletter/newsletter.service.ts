import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { NewsletterStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SubscribeNewsletterDto } from './dto/subscribe-newsletter.dto';
import { UpdateNewsletterStatusDto } from './dto/update-newsletter-status.dto';

@Injectable()
export class NewsletterService {
  constructor(private readonly prisma: PrismaService) {}

  async subscribe(dto: SubscribeNewsletterDto) {
    if (dto.consent !== true) throw new BadRequestException('Newsletter consent is required.');
    const email = dto.email.trim().toLowerCase();
    const source = (dto.source?.trim() || 'website').slice(0, 80);
    const firstName = dto.firstName?.trim().slice(0, 80) || null;
    const existing = await this.prisma.newsletterSubscription.findUnique({ where: { email } });
    if (existing?.status === NewsletterStatus.SUBSCRIBED) {
      return { message: 'This email is already subscribed.', status: existing.status };
    }
    const subscription = await this.prisma.$transaction(async tx => {
      const saved = await tx.newsletterSubscription.upsert({
        where: { email },
        create: { email, firstName, source, consentAt: new Date(), status: NewsletterStatus.SUBSCRIBED },
        update: { firstName, source, consentAt: new Date(), status: NewsletterStatus.SUBSCRIBED, subscribedAt: new Date(), unsubscribedAt: null },
      });
      await tx.newsletterSubscriptionEvent.create({
        data: { subscriptionId: saved.id, action: existing ? 'RESUBSCRIBED' : 'SUBSCRIBED' },
      });
      return saved;
    });
    return { message: 'Newsletter subscription confirmed.', status: subscription.status };
  }

  async list(query?: string, status?: string, pageValue?: string) {
    if (status && !Object.values(NewsletterStatus).includes(status as NewsletterStatus)) {
      throw new BadRequestException('Invalid newsletter subscription status.');
    }
    const parsedPage = Number(pageValue ?? 1);
    const page = Number.isInteger(parsedPage) && parsedPage > 0 ? Math.min(parsedPage, 100000) : 1;
    const limit = 25;
    const term = query?.trim().slice(0, 100);
    const where: Prisma.NewsletterSubscriptionWhereInput = {
      ...(status ? { status: status as NewsletterStatus } : {}),
      ...(term ? { OR: [
        { email: { contains: term, mode: 'insensitive' } },
        { firstName: { contains: term, mode: 'insensitive' } },
      ] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.newsletterSubscription.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        include: { events: { orderBy: { createdAt: 'desc' }, take: 10 } },
      }),
      this.prisma.newsletterSubscription.count({ where }),
    ]);
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async updateStatus(adminId: string, id: string, dto: UpdateNewsletterStatusDto) {
    if (dto.status !== NewsletterStatus.UNSUBSCRIBED) {
      throw new BadRequestException('Administrators cannot subscribe or resubscribe a contact. The contact must opt in through the public signup form.');
    }
    const current = await this.prisma.newsletterSubscription.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Newsletter subscription not found.');
    if (current.status === dto.status) throw new ConflictException('The subscription already has this status.');
    const nextStatus = dto.status as NewsletterStatus;
    const updated = await this.prisma.$transaction(async tx => {
      const saved = await tx.newsletterSubscription.update({
        where: { id },
        data: {
          status: nextStatus,
          unsubscribedAt: new Date(),
        },
      });
      await tx.newsletterSubscriptionEvent.create({
        data: { subscriptionId: id, action: nextStatus, changedById: adminId, note: dto.note?.trim() || null },
      });
      return saved;
    });
    return { message: 'Newsletter subscription updated.', subscription: updated };
  }

  async remove(adminId: string, id: string) {
    const current = await this.prisma.newsletterSubscription.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Newsletter subscription not found.');
    await this.prisma.$transaction(async tx => {
      await tx.newsletterSubscriptionEvent.create({
        data: { subscriptionId: id, action: 'DELETED', changedById: adminId },
      });
      await tx.newsletterSubscription.delete({ where: { id } });
    });
    return { message: 'Newsletter subscription deleted.' };
  }
}
