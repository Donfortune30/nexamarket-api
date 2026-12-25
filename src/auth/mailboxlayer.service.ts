import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';

type MailboxlayerResult = {
  format_valid?: boolean;
  did_you_mean?: string;
  disposable?: boolean;
  free?: boolean;
  score?: number;
  mx_found?: boolean | null;
  smtp_check?: boolean | null;
  success?: boolean;
  error?: { code?: number; type?: string; info?: string };
};

type CacheEntry = { expiresAt: number; result: MailboxlayerResult };

@Injectable()
export class MailboxlayerService {
  private readonly logger = new Logger(MailboxlayerService.name);
  private readonly cache = new Map<string, CacheEntry>();
  private readonly cacheTtlMs = 60 * 60 * 1000;

  constructor(private readonly config: ConfigService) {}

  async validateForRegistration(email: string): Promise<void> {
    const accessKey = this.config.get<string>('APILAYER_ACCESS_KEY')?.trim();
    if (!accessKey) return;

    const normalized = email.trim().toLowerCase();
    const cacheKey = createHash('sha256').update(normalized).digest('hex');
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(key);
    }

    let result = this.cache.get(cacheKey)?.result;
    if (!result) {
      try {
        const url = new URL('https://api.apilayer.net/mailboxlayer/api/check');
        url.searchParams.set('access_key', accessKey);
        url.searchParams.set('email', normalized);
        const response = await fetch(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(4_000),
        });
        if (!response.ok) {
          this.logger.warn('Mailboxlayer returned HTTP ' + response.status + '; registration will continue to OTP.');
          return;
        }
        const payload = await response.json() as MailboxlayerResult;
        if (payload.error || payload.success === false || typeof payload.format_valid !== 'boolean') {
          this.logger.warn('Mailboxlayer returned an unusable validation response; registration will continue to OTP.');
          return;
        }
        result = payload;
        this.cache.set(cacheKey, { result, expiresAt: now + this.cacheTtlMs });
      } catch {
        this.logger.warn('Mailboxlayer request failed or timed out; registration will continue to OTP.');
        return;
      }
    }

    if (result.format_valid === false) {
      throw new BadRequestException('Please enter a valid email address.');
    }
    if (result.did_you_mean?.trim()) {
      throw new BadRequestException('Please check your email address. Did you mean ' + result.did_you_mean.trim() + '?');
    }
    if (result.disposable === true) {
      throw new BadRequestException('Temporary or disposable email addresses cannot be used to create a NexaMarket account.');
    }
    // Free providers, catch-all domains, low scores and uncertain SMTP results are not
    // hard-blocked. NexaMarket's own OTP remains the proof of mailbox ownership.
  }
}
