import { Injectable, ServiceUnavailableException, BadGatewayException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProductStatus, UserRole, VendorStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ChatAssistantHistoryDto } from './dto/chat-assistant-history.dto';

type AssistantUser = { id: string; role: UserRole };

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
    const apiKey = this.config.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableException('Nexa Assist is ready, but its free Gemini API key has not been configured. Add GEMINI_API_KEY in Admin Console → Marketplace settings → Environment Variables.');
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

    const model = this.config.get<string>('GEMINI_MODEL')?.trim() || 'gemini-3.8-flash';
    let response: Response;
    try {
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [
            ...history.slice(-8).map(turn => ({ role: turn.role, parts: [{ text: this.redactPrivateDetails(turn.text) }] })),
            { role: 'user', parts: [{ text: message }] },
          ],
          generationConfig: { temperature: 0.35, maxOutputTokens: 500 },
        }),
        signal: AbortSignal.timeout(35_000),
      });
    } catch {
      throw new BadGatewayException('Nexa Assist could not reach its AI provider. Please try again shortly.');
    }

    if (response.status === 403) {
      throw new ServiceUnavailableException('The configured Gemini project does not currently have free-tier generation access. NexaMarket will not enable paid billing.');
    }
    if (response.status === 503) {
      throw new ServiceUnavailableException('Gemini is temporarily busy. Please try again shortly; NexaMarket will not switch to paid billing.');
    }
    if (response.status === 429) {
      throw new ServiceUnavailableException('Nexa Assist has reached its free usage limit. Please try again later.');
    }
    if (response.status === 401 || response.status === 400) {
      throw new ServiceUnavailableException('The Gemini API key or model configuration was rejected. Check the NexaMarket AI settings.');
    }
    if (!response.ok) throw new BadGatewayException('Nexa Assist is temporarily unavailable.');

    const result = await response.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const answer = result.candidates?.[0]?.content?.parts?.map(part => part.text ?? '').join('').trim();
    if (!answer) throw new BadGatewayException('Nexa Assist returned an empty response. Please try again.');
    return { reply: answer, provider: 'gemini', model };
  }
}
