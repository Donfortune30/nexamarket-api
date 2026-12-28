import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from './auth/decorators/public.decorator';
import { PrismaService } from './prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Render's configured /api/v1/health check is a readiness probe:
   * do not report the API as ready when its database is unreachable.
   */
  @Public()
  @Get()
  async getHealth() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: 'ok',
        service: 'nexamarket-api',
        version: '0.1.0',
        dependencies: { database: 'connected' },
      };
    } catch {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        service: 'nexamarket-api',
        dependencies: { database: 'unavailable' },
      });
    }
  }

  /** Process liveness remains independent of database readiness. */
  @Public()
  @Get('live')
  getLiveness() {
    return { status: 'ok', service: 'nexamarket-api', version: '0.1.0' };
  }
}
