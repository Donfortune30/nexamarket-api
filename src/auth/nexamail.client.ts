import type { ConfigService } from '@nestjs/config';

export interface NexaMailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  tag: string;
}

/**
 * Sends transactional mail through the NexaMarket-owned NexaMail API.
 * NexaMail queues the message and returns HTTP 202; it does not imply inbox delivery.
 */
export async function sendNexaMail(config: ConfigService, message: NexaMailMessage): Promise<void> {
  const baseUrl = config.get<string>('NEXAMAIL_API_URL')?.trim().replace(/\/+$/, '');
  const apiKey = config.get<string>('NEXAMAIL_API_KEY');
  const from = config.get<string>('EMAIL_FROM')?.trim();
  const fromName = config.get<string>('EMAIL_FROM_NAME')?.trim() || 'NexaMarket';

  if (!baseUrl || !apiKey || !from) {
    throw new Error('NexaMail delivery is not configured.');
  }
  if (!/^https:\/\//i.test(baseUrl)) {
    throw new Error('NexaMail API URL must use HTTPS.');
  }

  const senderMatch = from.match(/^(.*?)<([^<>]+)>$/);
  const senderEmail = senderMatch ? senderMatch[2].trim() : from;
  const senderName = senderMatch?.[1].trim().replace(/^['"]|['"]$/g, '') || fromName;
  const sender = senderMatch ? from : senderName + ' <' + senderEmail + '>';

  const response = await fetch(baseUrl + '/v1/messages', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ to: message.to, from: sender, subject: message.subject, text: message.text, html: message.html, tag: message.tag }),
    signal: AbortSignal.timeout(15_000),
  });

  if (response.status !== 202) {
    throw new Error('NexaMail did not accept the message (HTTP ' + response.status + ').');
  }
}
