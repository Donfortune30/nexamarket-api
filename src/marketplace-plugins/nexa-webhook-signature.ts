import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Sign the exact bytes sent over the wire. Receivers must verify the original
 * request body, not a parsed and re-serialized JSON object.
 */
export function createWebhookSignature(
  secret: string,
  timestamp: string,
  eventId: string,
  rawBody: Buffer,
): string {
  const prefix = Buffer.from(timestamp + '.' + eventId + '.', 'utf8');
  const digest = createHmac('sha256', secret)
    .update(Buffer.concat([prefix, rawBody]))
    .digest('hex');
  return 'sha256=' + digest;
}

/** Constant-time comparison for a NexaMarket webhook signature header. */
export function verifyWebhookSignature(
  secret: string,
  timestamp: string,
  eventId: string,
  rawBody: Buffer,
  suppliedSignature: string,
): boolean {
  if (!/^sha256=[a-f0-9]{64}$/i.test(suppliedSignature)) return false;
  const expected = Buffer.from(createWebhookSignature(secret, timestamp, eventId, rawBody).slice(7), 'hex');
  const supplied = Buffer.from(suppliedSignature.slice(7), 'hex');
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}
