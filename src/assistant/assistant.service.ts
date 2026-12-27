import { Injectable, ServiceUnavailableException, BadGatewayException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProductStatus, UserRole, VendorStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ChatAssistantHistoryDto } from './dto/chat-assistant-history.dto';

type AssistantUser = { id: string; role: UserRole };
const MODEL = '@cf/zai-org/glm-4.7-flash';
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'where', 'how',
  'can', 'you', 'your', 'are', 'does', 'have', 'has', 'want', 'need', 'find',
  'show', 'please', 'help', 'about', 'into', 'under', 'over', 'best', 'some',
]);

@Injectable()
export class AssistantService {
  constructor(private readonly config: ConfigService, private readonly prisma: PrismaService) {}

  private async catalogueContext(message: string) {
    const terms = [...new Set((message.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])
      .filter(term => !STOP_WORDS.has(term)))].slice(0, 5);
    const searchOr: Prisma.ProductWhereInput[] = terms.flatMap(term => [
      { name: { contains: term, mode: 'insensitive' } },
      { description: { contains: term, mode: 'insensitive' } },
      { category: { is: { name: { contains: term, mode: 'insensitive' } } } },
      { vendor: { is: { name: { contains: term, mode: 'insensitive' } } } },
    ]);
    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.ACTIVE,
      vendor: { is: { status: VendorStatus.APPROVED } },
      ...(searchOr.length ? { OR: searchOr } : {}),
    };
    const products = await this.prisma.product.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 6,
      select: {
        id: true,
        name: true,
        description: true,
        price: true,
        currency: true,
        stock: true,
        category: { select: { name: true } },
        vendor: { select: { name: true } },
      },
    });
    return products.map(product => ({
      name: product.name,
      description: product.description?.slice(0, 240) ?? null,
      price: String(product.price),
      currency: product.currency,
      inStock: product.stock > 0,
      category: product.category?.name ?? null,
      seller: product.vendor.name,
      link: `/products/${product.id}`,
    }));
  }

  private redactPrivateDetails(value: string) {
    return value
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email redacted]')
      .replace(/(?:\+?234|0)\s?[\d\s().-]{9,14}/g, '[phone number redacted]')
      .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[card-like number redacted]');
  }

  async reply(user: AssistantUser, rawMessage: string, history: ChatAssistantHistoryDto[] = []) {
    const accountId = this.config.get<string>('CLOUDFLARE_ACCOUNT_ID')?.trim();
    const token = this.config.get<string>('CLOUDFLARE_AI_TOKEN')?.trim();
    if (!accountId || !token) {
      throw new ServiceUnavailableException('Nexa Assist is ready, but Cloudflare Workers AI is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_AI_TOKEN in Admin Console → Marketplace settings → Environment Variables.');
    }
    if (!/^[a-f0-9]{32}$/i.test(accountId)) {
      throw new ServiceUnavailableException('The Cloudflare account ID is invalid. Check the NexaMarket AI settings.');
    }

    const message = this.redactPrivateDetails(rawMessage.trim());
    const catalogue = user.role === UserRole.CUSTOMER ? await this.catalogueContext(message) : [];
    const roleGuidance = user.role === UserRole.VENDOR
      ? 'You are assisting an authenticated NexaMarket seller. Explain how to use product and inventory, customer orders, fulfilment, returns, payouts, customer conversations and product questions. Give concise step-by-step guidance and internal dashboard paths. Do not invent account-specific metrics or claim to have changed anything.'
      : 'You are assisting a NexaMarket customer. Help with shopping, product discovery, delivery addresses, order history, returns, saved items, rewards and support. Use the supplied live catalogue for product names, sellers, prices, stock and product links. Never invent a price or claim an item is in stock unless the catalogue says so.';

    const systemInstruction = [
      'You are Nexa Assist, the official marketplace helper inside NexaMarket.',
      roleGuidance,
      'Be concise, friendly and practical. Use Nigerian Naira when the catalogue currency is NGN.',
      'You are read-only. You cannot place or cancel orders, issue refunds, change stock, transfer money, change payouts, book paid shipments or edit account data. Direct the user to the relevant dashboard page for actions.',
      'Never request passwords, one-time codes, card numbers, bank credentials or secret keys.',
      'Use only internal NexaMarket paths for links. Do not invent policies, delivery promises, product facts or external URLs.',
      'If information is missing, ask one short clarifying question.',
      `Role: ${user.role}.`,
      `Live product catalogue matches (may be empty): ${JSON.stringify(catalogue)}`,
    ].join('\n');

    let response: Response;
    try {
      response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${MODEL}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [
            { role: 'system', content: systemInstruction },
            ...history.slice(-8).map(turn => ({
              role: turn.role === 'model' ? 'assistant' : 'user',
              content: this.redactPrivateDetails(turn.text),
            })),
            { role: 'user', content: message },
          ],
          max_completion_tokens: 500,
          temperature: 0.35,
          stream: false,
        }),
        signal: AbortSignal.timeout(35_000),
      });
    } catch {
      throw new BadGatewayException('Nexa Assist could not reach Cloudflare Workers AI. Please try again shortly.');
    }

    if (response.status === 401) {
      throw new ServiceUnavailableException('Cloudflare rejected the Nexa Assist token. Check the protected API token configuration.');
    }
    if (response.status === 403) {
      throw new ServiceUnavailableException('Cloudflare denied Workers AI access. Confirm the token has Workers AI Read and Workers AI Edit permissions. NexaMarket will not enable a paid plan.');
    }
    if (response.status === 429) {
      throw new ServiceUnavailableException('Nexa Assist has reached the Cloudflare free daily allowance or rate limit. The free allowance resets daily; NexaMarket will not upgrade to a paid plan.');
    }
    if (response.status === 503) {
      throw new ServiceUnavailableException('Cloudflare Workers AI is temporarily at capacity. Please try again shortly.');
    }
    if (!response.ok) throw new BadGatewayException('Nexa Assist is temporarily unavailable.');

    const payload = await response.json() as {
      success?: boolean;
      result?: {
        response?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      choices?: Array<{ message?: { content?: string } }>;
      errors?: Array<{ message?: string }>;
    };
    const answer = (
      payload.result?.response
      ?? payload.result?.choices?.[0]?.message?.content
      ?? payload.choices?.[0]?.message?.content
      ?? ''
    ).trim();
    if (payload.success === false || !answer) {
      throw new BadGatewayException(payload.errors?.[0]?.message || 'Nexa Assist returned an empty response. Please try again.');
    }
    return { reply: answer, provider: 'cloudflare-workers-ai', model: MODEL };
  }
}
