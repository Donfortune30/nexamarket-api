import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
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
    try {
      return await this.prisma.storeContentPage.create({
        data: { ...input, createdById: actorId, updatedById: actorId },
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
    const page = await this.prisma.storeContentPage.findUnique({ where: { id }, select: { id: true } });
    if (!page) throw new NotFoundException('Content page not found.');
    try {
      return await this.prisma.storeContentPage.update({
        where: { id },
        data: { ...input, updatedById: actorId },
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

  async getPublished(slug: string) {
    const page = await this.prisma.storeContentPage.findFirst({
      where: { slug, status: StoreContentStatus.PUBLISHED, publishedAt: { not: null } },
      select: { slug: true, title: true, summary: true, body: true, seoTitle: true, seoDescription: true, publishedAt: true, updatedAt: true },
    });
    if (!page) throw new NotFoundException('Published content page not found.');
    return page;
  }
}
