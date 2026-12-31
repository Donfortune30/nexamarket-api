import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { encryptWebhookSecret } from './nexa-webhook-delivery.service';

const SCOPE = /^[a-z][a-z0-9._:-]{1,79}$/;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\\[|\\]$/g, '').replace(/\\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === '::' || host === '::1' || host.startsWith('fc') || host.startsWith('fd') || /^fe[89ab]/.test(host)) return true;
  if (host.startsWith('::ffff:')) return isPrivateOrLocalHostname(host.slice(7));
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some(part => !/^\\d{1,3}$/.test(part) || Number(part) > 255)) return false;
  const [a, b] = parts.map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168)) ||
    (a === 198 && (b === 18 || b === 19));
}
@Injectable()
export class NexaApiGatewayService {
  constructor(private readonly prisma: PrismaService) {}

  async overview() {
    const [activeKeys, revokedKeys, activeWebhooks] = await Promise.all([
      this.prisma.apiGatewayKey.count({ where: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } }),
      this.prisma.apiGatewayKey.count({ where: { revokedAt: { not: null } } }),
      this.prisma.apiGatewayWebhook.count({ where: { isActive: true } }),
    ]);
    return { activeKeys, revokedKeys, activeWebhooks, authentication: 'key-digest-storage', delivery: 'subscription-registry-only', generatedAt: new Date().toISOString() };
  }

  async listKeys() {
    return this.prisma.apiGatewayKey.findMany({ orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, name: true, keyPrefix: true, scopes: true, rateLimitPerMinute: true, monthlyQuota: true, usageCount: true, lastUsedAt: true, expiresAt: true, revokedAt: true, createdAt: true } });
  }

  async createKey(input: any, actorId: string) {
    const name = String(input?.name ?? '').trim();
    if (name.length < 2 || name.length > 100) throw new BadRequestException('Key name must contain 2–100 characters.');
    const scopes = this.validateScopes(input?.scopes);
    const rateLimitPerMinute = Number(input?.rateLimitPerMinute ?? 60);
    const monthlyQuota = input?.monthlyQuota == null || input.monthlyQuota === '' ? null : Number(input.monthlyQuota);
    if (!Number.isInteger(rateLimitPerMinute) || rateLimitPerMinute < 1 || rateLimitPerMinute > 10000) throw new BadRequestException('Rate limit must be an integer from 1 to 10,000 requests per minute.');
    if (monthlyQuota !== null && (!Number.isInteger(monthlyQuota) || monthlyQuota < 1 || monthlyQuota > 100000000)) throw new BadRequestException('Monthly quota must be an integer from 1 to 100,000,000.');
    const expiresAt = input?.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())) throw new BadRequestException('Expiry must be a valid future date.');
    const rawKey = 'nexa_live_' + randomBytes(32).toString('hex');
    const keyPrefix = rawKey.slice(0, 20);
    const keyHash = createHash('sha256').update(rawKey).digest('hex');
    const record = await this.prisma.apiGatewayKey.create({ data: { name, keyPrefix, keyHash, scopes, rateLimitPerMinute, monthlyQuota, expiresAt, createdById: actorId }, select: { id: true, name: true, keyPrefix: true, scopes: true, rateLimitPerMinute: true, monthlyQuota: true, expiresAt: true, createdAt: true } });
    return { key: record, secret: rawKey, warning: 'Copy this secret now. It is not stored in recoverable form and cannot be displayed again.' };
  }

  async revokeKey(id: string) {
    const row = await this.prisma.apiGatewayKey.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('API key not found.');
    if (row.revokedAt) return { id, revoked: true };
    await this.prisma.apiGatewayKey.update({ where: { id }, data: { revokedAt: new Date() } });
    return { id, revoked: true };
  }

  async rotateKey(id: string) {
    const old = await this.prisma.apiGatewayKey.findUnique({ where: { id } });
    if (!old) throw new NotFoundException('API key not found.');
    if (old.revokedAt) throw new BadRequestException('A revoked key cannot be rotated.');
    const rawKey = 'nexa_live_' + randomBytes(32).toString('hex');
    const keyPrefix = rawKey.slice(0, 20);
    const keyHash = createHash('sha256').update(rawKey).digest('hex');
    const created = await this.prisma.$transaction(async tx => {
      await tx.apiGatewayKey.update({ where: { id }, data: { revokedAt: new Date() } });
      return tx.apiGatewayKey.create({ data: { name: old.name, keyPrefix, keyHash, scopes: old.scopes, rateLimitPerMinute: old.rateLimitPerMinute, monthlyQuota: old.monthlyQuota, expiresAt: old.expiresAt, createdById: old.createdById }, select: { id: true, name: true, keyPrefix: true, scopes: true, rateLimitPerMinute: true, monthlyQuota: true, expiresAt: true, createdAt: true } });
    });
    return { key: created, secret: rawKey, warning: 'The previous key has been revoked. Copy this new secret now; it cannot be displayed again.' };
  }

  async listWebhooks() {
    return this.prisma.apiGatewayWebhook.findMany({ orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, name: true, targetUrl: true, events: true, isActive: true, createdById: true, createdAt: true, updatedAt: true, signingSecretCiphertext: false } });
  }

  async saveWebhook(input: any, actorId: string) {
    const name = String(input?.name ?? '').trim();
    const targetUrl = String(input?.targetUrl ?? '').trim();
    const events: string[] = Array.isArray(input?.events)
      ? [...new Set<string>(input.events.map((x: unknown) => String(x).trim()).filter((x: string) => Boolean(x)))]
      : [];
    if (name.length < 2 || name.length > 100) throw new BadRequestException('Webhook name must contain 2–100 characters.');
    if (!events.length || events.length > 30 || events.some(x => !SCOPE.test(x))) throw new BadRequestException('Provide 1–30 valid event identifiers.');
    let parsed: URL;
    try { parsed = new URL(targetUrl); } catch { throw new BadRequestException('Webhook target must be a valid HTTPS URL.'); }
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || isPrivateOrLocalHostname(host)) throw new BadRequestException('Webhook target must use HTTPS and a publicly routable hostname.');
    if (targetUrl.length > 500) throw new BadRequestException('Webhook target URL is too long.');
    if (input?.id) {
      const existing = await this.prisma.apiGatewayWebhook.findUnique({ where: { id: String(input.id) } });
      if (!existing) throw new NotFoundException('Webhook subscription not found.');
      const signingSecret = existing.signingSecretCiphertext ? null : 'nexa_whsec_' + randomBytes(32).toString('hex');
      const updated = await this.prisma.apiGatewayWebhook.update({ where: { id: existing.id }, data: { name, targetUrl, events, isActive: input.isActive !== false, ...(signingSecret ? { signingSecretCiphertext: encryptWebhookSecret(signingSecret) } : {}) }, select: { id: true, name: true, targetUrl: true, events: true, isActive: true, createdAt: true, updatedAt: true } });
      return signingSecret ? { ...updated, signingSecret, warning: 'A signing secret was generated for this existing subscription. Copy it now; it cannot be displayed again.' } : updated;
    }
    const signingSecret = 'nexa_whsec_' + randomBytes(32).toString('hex');
    const webhook = await this.prisma.apiGatewayWebhook.create({ data: { name, targetUrl, events, createdById: actorId, signingSecretCiphertext: encryptWebhookSecret(signingSecret) }, select: { id: true, name: true, targetUrl: true, events: true, isActive: true, createdAt: true, updatedAt: true } });
    return { ...webhook, signingSecret, warning: 'Copy the signing secret now. It is encrypted for delivery and cannot be displayed again.' };
  }

  async deleteWebhook(id: string) {
    const result = await this.prisma.apiGatewayWebhook.deleteMany({ where: { id } });
    if (!result.count) throw new NotFoundException('Webhook subscription not found.');
    return { id, deleted: true };
  }

  private validateScopes(value: unknown): string[] {
    if (!Array.isArray(value) || !value.length || value.length > 30) throw new BadRequestException('Select 1–30 API scopes.');
    const scopes = [...new Set(value.map(x => String(x).trim()))];
    if (scopes.some(x => !SCOPE.test(x))) throw new BadRequestException('One or more API scopes are invalid.');
    return scopes;
  }
}
