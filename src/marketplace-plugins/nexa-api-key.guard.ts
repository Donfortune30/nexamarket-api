import { CanActivate, ExecutionContext, ForbiddenException, HttpException, HttpStatus, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

export const NEXA_API_SCOPES = 'nexa_api_scopes';
export const RequireNexaApiScopes = (...scopes: string[]) => SetMetadata(NEXA_API_SCOPES, scopes);

@Injectable()
export class NexaApiKeyGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string[]>(NEXA_API_SCOPES, [context.getHandler(), context.getClass()]) ?? [];
    const request = context.switchToHttp().getRequest();
    const supplied = request.headers['x-nexa-api-key'] ?? request.headers.authorization?.replace(/^Bearer\\s+/i, '');
    if (typeof supplied !== 'string' || !/^nexa_live_[a-f0-9]{64}$/.test(supplied)) throw new UnauthorizedException('A valid NexaMarket API key is required.');
    const prefix = supplied.slice(0, 20);
    const row = await this.prisma.apiGatewayKey.findUnique({ where: { keyPrefix: prefix } });
    if (!row) throw new UnauthorizedException('API key is invalid.');
    const digest = createHash('sha256').update(supplied).digest();
    const stored = Buffer.from(row.keyHash, 'hex');
    if (stored.length !== digest.length || !timingSafeEqual(stored, digest) || row.revokedAt || (row.expiresAt && row.expiresAt <= new Date())) {
      throw new UnauthorizedException('API key is invalid, expired or revoked.');
    }
    if (required.some(scope => !row.scopes.includes(scope))) throw new ForbiddenException('The API key does not grant the required scope.');
    const updated = await this.prisma.$queryRaw<Array<{ id: string }>>`
      UPDATE "ApiGatewayKey"
      SET
        "usageCount" = CASE WHEN "quotaWindowStart" IS NULL OR "quotaWindowStart" < date_trunc('month', NOW()) THEN 1 ELSE "usageCount" + 1 END,
        "quotaWindowStart" = date_trunc('month', NOW()),
        "minuteWindowCount" = CASE WHEN "minuteWindowStart" IS NULL OR "minuteWindowStart" < date_trunc('minute', NOW()) THEN 1 ELSE "minuteWindowCount" + 1 END,
        "minuteWindowStart" = date_trunc('minute', NOW()),
        "lastUsedAt" = NOW(),
        "updatedAt" = NOW()
      WHERE "id" = ${row.id}
        AND "revokedAt" IS NULL
        AND ("expiresAt" IS NULL OR "expiresAt" > NOW())
        AND ("monthlyQuota" IS NULL OR "quotaWindowStart" IS NULL OR "quotaWindowStart" < date_trunc('month', NOW()) OR "usageCount" < "monthlyQuota")
        AND ("minuteWindowStart" IS NULL OR "minuteWindowStart" < date_trunc('minute', NOW()) OR "minuteWindowCount" < "rateLimitPerMinute")
      RETURNING "id"
    `;
    if (!updated.length) {
      const current = await this.prisma.apiGatewayKey.findUnique({ where: { id: row.id } });
      if (!current || current.revokedAt || (current.expiresAt && current.expiresAt <= new Date())) throw new UnauthorizedException('API key is invalid, expired or revoked.');
      const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
      const minuteStart = new Date(); minuteStart.setUTCSeconds(0, 0);
      if (current.monthlyQuota !== null && current.quotaWindowStart && current.quotaWindowStart >= monthStart && current.usageCount >= current.monthlyQuota) throw new HttpException('Monthly API quota exceeded.', HttpStatus.TOO_MANY_REQUESTS);
      if (current.minuteWindowStart && current.minuteWindowStart >= minuteStart && current.minuteWindowCount >= current.rateLimitPerMinute) throw new HttpException('Per-minute API rate limit exceeded.', HttpStatus.TOO_MANY_REQUESTS);
      throw new HttpException('API usage limit reached. Retry shortly.', HttpStatus.TOO_MANY_REQUESTS);
    }
    request.nexaApiKey = { id: row.id, name: row.name, scopes: row.scopes };
    return true;
  }
}
