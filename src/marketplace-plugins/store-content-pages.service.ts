import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

type ContentPageInput = {
  id?: string;
  slug?: string;
  title?: string;
  summary?: string | null;
  body?: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
};

@Injectable()
export class StoreContentPagesService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.storeContentPage.findMany({
      orderBy: [{ updatedAt: 'desc' }],
      take: 200,
    });
  }

  async getPublished(slug: string) {
    const page = await this.prisma.storeContentPage.findFirst({
      where: { slug, status: 'PUBLISHED', publishedAt: { not: null } },
      select: { id: true, slug: true, title: true, summary: true, body: true, seoTitle: true, seoDescription: true, publishedAt: true, updatedAt: true },
    });
    if (!page) throw new NotFoundException('Content page not found.');
    return page;
  }

  async save(input: ContentPageInput, actorId?: string) {
    if (!input || typeof input !== 'object') throw new BadRequestException('Content page data is required.');
    const slug = String(input.slug ?? '').trim().toLowerCase();
    const title = String(input.title ?? '').trim();
    const body = String(input.body ?? '');
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120) {
      throw new BadRequestException('Use a URL-safe page slug with lowercase letters, numbers and hyphens.');
    }
    if (!title || title.length > 180) throw new BadRequestException('Page title is required and must be 180 characters or fewer.');
    if (!body.trim() || body.length > 100000) throw new BadRequestException('Page body is required and must be 100,000 characters or fewer.');
    const data = {
      title,
      summary: input.summary == null ? null : String(input.summary).trim().slice(0, 500),
      body,
      seoTitle: input.seoTitle == null ? null : String(input.seoTitle).trim().slice(0, 180),
      seoDescription: input.seoDescription == null ? null : String(input.seoDescription).trim().slice(0, 320),
      updatedById: actorId ?? null,
    };
    if (input.id) {
      const existing = await this.prisma.storeContentPage.findUnique({ where: { id: String(input.id) } });
      if (!existing) throw new NotFoundException('Content page not found.');
      return this.prisma.storeContentPage.update({ where: { id: existing.id }, data: { ...data, slug } });
    }
    return this.prisma.storeContentPage.upsert({
      where: { slug },
      create: { slug, ...data, createdById: actorId ?? null },
      update: data,
    });
  }

  async publish(id: string, actorId?: string) {
    const existing = await this.prisma.storeContentPage.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Content page not found.');
    return this.prisma.storeContentPage.update({
      where: { id },
      data: { status: 'PUBLISHED', publishedAt: new Date(), updatedById: actorId ?? null },
    });
  }

  async archive(id: string, actorId?: string) {
    const existing = await this.prisma.storeContentPage.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Content page not found.');
    return this.prisma.storeContentPage.update({
      where: { id },
      data: { status: 'ARCHIVED', updatedById: actorId ?? null },
    });
  }
}
