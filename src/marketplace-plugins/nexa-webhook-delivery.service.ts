import { BadRequestException, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createWebhookSignature } from './nexa-webhook-signature';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { PrismaService } from '../prisma/prisma.service';

const MAX_ATTEMPTS = 8;
const MAX_PAYLOAD_BYTES = 64 * 1024;

function encryptionKey(): Buffer {
  const raw = process.env.ADMIN_MFA_ENCRYPTION_KEY || '';
  const key = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new Error('Webhook signing-secret encryption is not configured.');
  return key;
}
export function encryptWebhookSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}
export function decryptWebhookSecret(value: string): string {
  const [iv, tag, data] = value.split('.');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}
function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const [a,b] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 168)) ||
      (a === 198 && (b === 18 || b === 19)));
  }
  if (family === 6) {
    const value = address.toLowerCase();
    return value !== '::' && value !== '::1' && !value.startsWith('fc') &&
      !value.startsWith('fd') && !/^fe[89ab]/.test(value) &&
      !value.startsWith('::ffff:');
  }
  return false;
}

@Injectable()
export class NexaWebhookDeliveryService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.timer = setInterval(() => { void this.processDue(); }, 5000);
    this.timer.unref?.();
    void this.processDue();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async recordEvent(tx: Prisma.TransactionClient, eventType: string, payload: Record<string, unknown>, eventId = randomBytes(18).toString('hex')) {
    if (!/^[a-z][a-z0-9._:-]{1,99}$/.test(eventType)) throw new BadRequestException('Invalid webhook event type.');
    const envelope = { id: eventId, type: eventType, createdAt: new Date().toISOString(), data: payload };
    if (Buffer.byteLength(JSON.stringify(envelope), 'utf8') > MAX_PAYLOAD_BYTES) throw new BadRequestException('Webhook payload exceeds 64 KB.');
    await tx.webhookEventOutbox.create({
      data: { eventId, eventType, payload: envelope as Prisma.InputJsonValue },
    });
    return { persisted: true, eventId };
  }

  async publishEvent(eventType: string, payload: Record<string, unknown>, eventId = randomBytes(18).toString('hex')) {
    const result = await this.prisma.$transaction(tx => this.recordEvent(tx, eventType, payload, eventId));
    void this.processDue();
    return result;
  }

  async outboxOverview() {
    const since = new Date(Date.now() - 24 * 60 * 60_000);
    const [pending, processing, failed, dispatchedLast24Hours] = await Promise.all([
      this.prisma.webhookEventOutbox.count({ where: { status: 'PENDING' } }),
      this.prisma.webhookEventOutbox.count({ where: { status: 'PROCESSING' } }),
      this.prisma.webhookEventOutbox.count({ where: { status: 'FAILED' } }),
      this.prisma.webhookEventOutbox.count({ where: { status: 'DISPATCHED', dispatchedAt: { gte: since } } }),
    ]);
    return { pending, processing, failed, dispatchedLast24Hours, generatedAt: new Date().toISOString() };
  }

  async listOutboxEvents() {
    return this.prisma.webhookEventOutbox.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { id: true, eventId: true, eventType: true, status: true, attempts: true, nextAttemptAt: true, lastError: true, dispatchedAt: true, createdAt: true },
    });
  }

  async retryOutboxEvent(id: string) {
    const result = await this.prisma.webhookEventOutbox.updateMany({
      where: { id, status: 'FAILED' },
      data: { status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), lastError: null, dispatchedAt: null },
    });
    if (!result.count) throw new BadRequestException('Only failed outbox events can be retried.');
    void this.processDue();
    return { queued: true, id };
  }

  async enqueueTest(webhookId: string) {
    const webhook = await this.prisma.apiGatewayWebhook.findUnique({ where: { id: webhookId }, select: { id: true, isActive: true, events: true } });
    if (!webhook) throw new BadRequestException('Webhook subscription not found.');
    if (!webhook.isActive) throw new BadRequestException('Enable this webhook before sending a test.');
    const eventType = 'webhook.test';
    const eventId = 'test_' + randomBytes(16).toString('hex');
    await this.prisma.apiGatewayWebhookDelivery.create({
      data: { webhookId, eventId, eventType, payload: { id: eventId, type: eventType, createdAt: new Date().toISOString(), data: { message: 'NexaMarket webhook test', subscriptionId: webhookId } } as Prisma.InputJsonValue },
    });
    void this.processDue();
    return { queued: true, eventId };
  }

  async listDeliveries(webhookId?: string) {
    return this.prisma.apiGatewayWebhookDelivery.findMany({
      where: webhookId ? { webhookId } : {},
      orderBy: { createdAt: 'desc' }, take: 100,
      select: { id: true, webhookId: true, eventId: true, eventType: true, status: true, attempts: true, nextAttemptAt: true, responseStatus: true, responseBody: true, lastError: true, deliveredAt: true, createdAt: true },
    });
  }

  async retryDelivery(id: string) {
    const result = await this.prisma.apiGatewayWebhookDelivery.updateMany({
      where: { id, status: { in: ['FAILED', 'RETRYING'] } },
      data: { status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), lastError: null, responseStatus: null, responseBody: null },
    });
    if (!result.count) throw new BadRequestException('Only failed or retrying deliveries can be manually retried.');
    void this.processDue();
    return { queued: true, id };
  }

  async processDue() {
    if (this.running) return;
    this.running = true;
    try {
      const staleBefore = new Date(Date.now() - 2 * 60_000);
      await this.prisma.webhookEventOutbox.updateMany({
        where: { status: 'PROCESSING', updatedAt: { lt: staleBefore } },
        data: { status: 'PENDING', nextAttemptAt: new Date(), lastError: 'Recovered an interrupted outbox dispatch.' },
      });
      await this.prisma.apiGatewayWebhookDelivery.updateMany({
        where: { status: 'PROCESSING', updatedAt: { lt: staleBefore } },
        data: { status: 'RETRYING', nextAttemptAt: new Date(), lastError: 'Recovered an interrupted webhook delivery.' },
      });
      await this.processOutboxDue();
      const due = await this.prisma.apiGatewayWebhookDelivery.findMany({
        where: { status: { in: ['PENDING', 'RETRYING'] }, nextAttemptAt: { lte: new Date() } },
        orderBy: { createdAt: 'asc' }, take: 5,
        include: { webhook: true },
      });
      for (const delivery of due) {
        const claimed = await this.prisma.apiGatewayWebhookDelivery.updateMany({
          where: { id: delivery.id, status: delivery.status },
          data: { status: 'PROCESSING' },
        });
        if (!claimed.count) continue;
        await this.deliver(delivery);
      }
    } catch {
      // A later poll safely picks up work that was not claimed.
    } finally { this.running = false; }
  }

  private async processOutboxDue() {
    const due = await this.prisma.webhookEventOutbox.findMany({
      where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });
    for (const event of due) {
      const claimed = await this.prisma.webhookEventOutbox.updateMany({
        where: { id: event.id, status: 'PENDING', nextAttemptAt: { lte: new Date() } },
        data: { status: 'PROCESSING', attempts: { increment: 1 } },
      });
      if (!claimed.count) continue;
      try {
        const subscriptions = await this.prisma.apiGatewayWebhook.findMany({
          where: { isActive: true, events: { has: event.eventType }, signingSecretCiphertext: { not: null } },
          select: { id: true },
        });
        if (subscriptions.length) {
          await this.prisma.apiGatewayWebhookDelivery.createMany({
            data: subscriptions.map(webhook => ({
              webhookId: webhook.id,
              eventId: event.eventId,
              eventType: event.eventType,
              payload: event.payload as Prisma.InputJsonValue,
            })),
            skipDuplicates: true,
          });
        }
        await this.prisma.webhookEventOutbox.update({
          where: { id: event.id },
          data: { status: 'DISPATCHED', dispatchedAt: new Date(), lastError: null },
        });
      } catch (error: any) {
        const attempts = event.attempts + 1;
        const retry = attempts < 12;
        const delayMs = Math.min(15 * 60_000, 5000 * (2 ** Math.min(attempts - 1, 8)));
        await this.prisma.webhookEventOutbox.update({
          where: { id: event.id },
          data: {
            status: retry ? 'PENDING' : 'FAILED',
            nextAttemptAt: new Date(Date.now() + delayMs),
            lastError: String(error?.message || 'Webhook event dispatch failed').slice(0, 1000),
          },
        });
      }
    }
  }

  private async deliver(delivery: any) {
    const attempt = delivery.attempts + 1;
    try {
      if (!delivery.webhook.isActive || !delivery.webhook.signingSecretCiphertext) throw new Error('Webhook is disabled or has no signing secret.');
      const url = new URL(delivery.webhook.targetUrl);
      if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443') throw new Error('Webhook target must use HTTPS on the standard port.');
      const resolved = await lookup(url.hostname, { all: true, verbatim: true });
      if (!resolved.length || resolved.some(item => !isPublicAddress(item.address))) throw new Error('Webhook hostname resolves to a non-public IP address.');
      const pinned = resolved[0];
      const rawBody = JSON.stringify(delivery.payload);
      if (Buffer.byteLength(rawBody, 'utf8') > MAX_PAYLOAD_BYTES) throw new Error('Webhook payload exceeds the delivery limit.');
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const secret = decryptWebhookSecret(delivery.webhook.signingSecretCiphertext);
      const signature = createWebhookSignature(secret, timestamp, delivery.eventId, Buffer.from(rawBody, 'utf8'));
      const result = await this.send(url, pinned.address, pinned.family, rawBody, {
        'Content-Type': 'application/json',
        'User-Agent': 'NexaMarket-Webhooks/1.0',
        'X-Nexa-Event': delivery.eventType,
        'X-Nexa-Event-Id': delivery.eventId,
        'X-Nexa-Timestamp': timestamp,
        'X-Nexa-Signature': 'sha256=' + signature,
      });
      if (result.status >= 200 && result.status < 300) {
        await this.prisma.apiGatewayWebhookDelivery.update({ where: { id: delivery.id }, data: { status: 'DELIVERED', attempts: attempt, responseStatus: result.status, responseBody: result.body, lastError: null, deliveredAt: new Date() } });
        return;
      }
      throw Object.assign(new Error('Webhook endpoint returned HTTP ' + result.status), { status: result.status, body: result.body });
    } catch (error: any) {
      const retry = attempt < MAX_ATTEMPTS;
      const delayMs = Math.min(15 * 60_000, 15_000 * (2 ** Math.min(attempt - 1, 6)));
      await this.prisma.apiGatewayWebhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: retry ? 'RETRYING' : 'FAILED', attempts: attempt,
          nextAttemptAt: new Date(Date.now() + delayMs),
          responseStatus: Number.isInteger(error?.status) ? error.status : null,
          responseBody: typeof error?.body === 'string' ? error.body.slice(0, 1000) : null,
          lastError: String(error?.message || 'Webhook delivery failed').slice(0, 1000),
        },
      });
    }
  }

  private send(url: URL, address: string, family: number, body: string, headers: Record<string, string>): Promise<{status:number;body:string}> {
    return new Promise((resolve, reject) => {
      const req = httpsRequest(url, {
        method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
        servername: url.hostname,
        lookup: ((_hostname: string, _options: unknown, callback: (error: Error | null, address: string, family: number) => void) => callback(null, address, family)) as any,
        timeout: 10000,
      }, response => {
        let text = '';
        response.on('data', chunk => { if (text.length < 1000) text += Buffer.from(chunk).toString('utf8').slice(0, 1000 - text.length); });
        response.on('end', () => resolve({ status: response.statusCode ?? 0, body: text }));
      });
      req.on('timeout', () => req.destroy(new Error('Webhook request timed out.')));
      req.on('error', reject);
      req.end(body);
    });
  }
}
