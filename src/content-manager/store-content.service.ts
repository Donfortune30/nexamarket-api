import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StoreContentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class StoreContentService {
  constructor(private readonly prisma: PrismaService) {}

  async overview() {
    const grouped = await this.prisma.storeContentPage.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    return { pagesByStatus: grouped, generatedAt: new Date().toISOString() };
  }

  list(status?: StoreContentStatus) {
    return this.prisma.storeContentPage.findMany({
      ...(status ? { where: { status } } : {}),
      orderBy: [{ updatedAt: 'desc' }],
      take: 100,
      select: {
        id: true, slug: true, title: true, summary: true, status: true,
        seoTitle: true, seoDescription: true, publishedAt: true, createdAt: true, updatedAt: true,
      },
    });
  }

  async create(input: {
    slug: string; title: string; body: string; summary?: string;
    seoTitle?: string; seoDescription?: string;
  }, actorId?: string) {
    this.validatePageInput(input, true);
    try {
      return await this.prisma.storeContentPage.create({
        data: { slug: input.slug, title: input.title, body: input.body, summary: input.summary, seoTitle: input.seoTitle, seoDescription: input.seoDescription, createdById: actorId, updatedById: actorId },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A content page with this slug already exists.');
      }
      throw error;
    }
  }

  async update(id: string, input: {
    slug?: string; title?: string; body?: string; summary?: string | null;
    seoTitle?: string | null; seoDescription?: string | null;
  }, actorId?: string) {
    if (!id?.trim()) throw new BadRequestException('A page ID is required.');
    this.validatePageInput(input, false);
    const page = await this.prisma.storeContentPage.findUnique({ where: { id }, select: { id: true } });
    if (!page) throw new NotFoundException('Content page not found.');
    try {
      return await this.prisma.storeContentPage.update({
        where: { id },
        data: { ...(input.slug !== undefined ? { slug: input.slug } : {}), ...(input.title !== undefined ? { title: input.title } : {}), ...(input.body !== undefined ? { body: input.body } : {}), ...(input.summary !== undefined ? { summary: input.summary } : {}), ...(input.seoTitle !== undefined ? { seoTitle: input.seoTitle } : {}), ...(input.seoDescription !== undefined ? { seoDescription: input.seoDescription } : {}), updatedById: actorId },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A content page with this slug already exists.');
      }
      throw error;
    }
  }

  async publish(id: string) {
    const page = await this.prisma.storeContentPage.findUnique({ where: { id }, select: { id: true } });
    if (!page) throw new NotFoundException('Content page not found.');
    return this.prisma.storeContentPage.update({
      where: { id },
      data: { status: StoreContentStatus.PUBLISHED, publishedAt: new Date() },
    });
  }

  async archive(id: string) {
    const page = await this.prisma.storeContentPage.findUnique({ where: { id }, select: { id: true } });
    if (!page) throw new NotFoundException('Content page not found.');
    return this.prisma.storeContentPage.update({
      where: { id },
      data: { status: StoreContentStatus.ARCHIVED },
    });
  }

  private validatePageInput(input: Record<string, unknown>, creating: boolean) {
    if (creating || input.slug !== undefined) {
      if (typeof input.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.slug) || input.slug.length > 120) {
        throw new BadRequestException('Slug must use lowercase letters, numbers and hyphens.');
      }
    }
    if (creating || input.title !== undefined) {
      if (typeof input.title !== 'string' || input.title.trim().length < 2 || input.title.length > 180) {
        throw new BadRequestException('Title must be between 2 and 180 characters.');
      }
    }
    if (creating || input.body !== undefined) {
      if (typeof input.body !== 'string' || !input.body.trim() || input.body.length > 40000) {
        throw new BadRequestException('Page body must contain text and be no longer than 40,000 characters.');
      }
    }
    for (const key of ['summary', 'seoTitle', 'seoDescription']) {
      const value = input[key];
      const max = key === 'seoDescription' || key === 'summary' ? 320 : 180;
      if (value !== undefined && value !== null && (typeof value !== 'string' || value.length > max)) {
        throw new BadRequestException(`${key} is invalid or too long.`);
      }
    }
  }

  async getPublished(slug: string) {
    const page = await this.prisma.storeContentPage.findFirst({
      where: { slug, status: StoreContentStatus.PUBLISHED, publishedAt: { not: null } },
      select: { slug: true, title: true, summary: true, body: true, seoTitle: true, seoDescription: true, publishedAt: true, updatedAt: true },
    });
    if (!page) throw new NotFoundException('Published content page not found.');
    return page;
  }
}
