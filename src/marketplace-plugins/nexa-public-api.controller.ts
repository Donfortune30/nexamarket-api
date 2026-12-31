import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { NexaApiKeyGuard, RequireNexaApiScopes } from './nexa-api-key.guard';

@Controller('public-api/v1')
@Public()
@UseGuards(NexaApiKeyGuard)
export class NexaPublicApiController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('products')
  @RequireNexaApiScopes('catalog.read')
  async products(@Query('page') pageValue?: string, @Query('limit') limitValue?: string) {
    const page = Math.max(1, Math.min(100000, Number.parseInt(pageValue ?? '1', 10) || 1));
    const limit = Math.max(1, Math.min(50, Number.parseInt(limitValue ?? '20', 10) || 20));
    const where = { status: 'ACTIVE' as const, vendor: { status: 'APPROVED' as const } };
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        select: {
          id: true, name: true, slug: true, description: true, price: true, currency: true,
          stock: true, images: true, createdAt: true,
          category: { select: { id: true, name: true, slug: true } },
          vendor: { select: { name: true, slug: true } },
        },
      }),
      this.prisma.product.count({ where }),
    ]);
    return { data: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
  }
}
