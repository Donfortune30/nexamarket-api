import { BadGatewayException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { PaymentStatus, OrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type PaystackResponse<T> = { status: boolean; message: string; data: T };
@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) {}

  private get secret() {
    const key = process.env.PAYSTACK_SECRET_KEY;
    if (!key || !key.startsWith('sk_live_')) throw new BadGatewayException('Live payment processing is not configured. Please contact marketplace support.');
    return key;
  }

  private async paystack<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(`https://api.paystack.co${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${this.secret}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
    const payload = await response.json() as PaystackResponse<T>;
    if (!response.ok || !payload.status) throw new BadGatewayException(payload.message || 'Payment provider request failed.');
    return payload.data;
  }

  async initialize(customerId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: { customer: { select: { email: true, firstName: true, lastName: true } }, payment: true },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.status !== OrderStatus.PENDING && order.status !== OrderStatus.PAID) throw new ConflictException('This order is not eligible for payment.');
    if (order.currency !== 'NGN') throw new ConflictException('Paystack checkout currently supports NGN orders only.');
    if (order.payment?.status === PaymentStatus.SUCCESS) throw new ConflictException('This order has already been paid.');
    const amountKobo = Math.round(Number(order.total) * 100);
    if (!Number.isSafeInteger(amountKobo) || amountKobo < 100) throw new ConflictException('Order amount is invalid for Paystack.');
    const reference = `NXM-${Date.now()}-${randomBytes(8).toString('hex')}`;
    const payment = await this.prisma.payment.upsert({
      where: { orderId },
      create: { orderId, provider: 'PAYSTACK', providerRef: reference, status: PaymentStatus.INITIATED, amount: order.total, currency: 'NGN', idempotencyKey: `paystack:${orderId}` },
      update: { provider: 'PAYSTACK', providerRef: reference, status: PaymentStatus.INITIATED, amount: order.total, currency: 'NGN' },
    });
    const callback = process.env.PAYSTACK_CALLBACK_URL || 'https://nexamarket-web.onrender.com/payment/callback';
    try {
      const result = await this.paystack<{ authorization_url: string; access_code: string; reference: string }>('/transaction/initialize', {
        method: 'POST',
        body: JSON.stringify({
          email: order.customer.email,
          amount: String(amountKobo),
          currency: 'NGN',
          reference,
          callback_url: callback,
          metadata: { orderId: order.id, orderNumber: order.orderNumber, paymentId: payment.id },
        }),
      });
      await this.prisma.payment.update({ where: { id: payment.id }, data: { providerRef: result.reference, status: PaymentStatus.PENDING } });
      return { authorizationUrl: result.authorization_url, reference: result.reference, provider: 'PAYSTACK' };
    } catch (error) {
      await this.prisma.payment.update({ where: { id: payment.id }, data: { status: PaymentStatus.FAILED } }).catch(() => undefined);
      throw error;
    }
  }

  private async reconcile(reference: string) {
    const verified = await this.paystack<{ reference: string; status: string; amount: number; currency: string; metadata?: { orderId?: string } }>(`/transaction/verify/${encodeURIComponent(reference)}`);
    if (verified.status !== 'success' || verified.currency !== 'NGN') return { accepted: false };
    const payment = await this.prisma.payment.findFirst({ where: { provider: 'PAYSTACK', providerRef: reference }, include: { order: true } });
    if (!payment) return { accepted: false };
    const expectedKobo = Math.round(Number(payment.amount) * 100);
    if (verified.amount !== expectedKobo || (verified.metadata?.orderId && verified.metadata.orderId !== payment.orderId)) {
      throw new ConflictException('Verified payment details do not match the marketplace order.');
    }
    await this.prisma.$transaction(async tx => {
      const current = await tx.payment.findUnique({ where: { id: payment.id } });
      if (!current || current.status === PaymentStatus.SUCCESS) return;
      await tx.payment.update({ where: { id: payment.id }, data: { status: PaymentStatus.SUCCESS } });
      await tx.order.update({ where: { id: payment.orderId }, data: { status: OrderStatus.PAID } });
      await tx.notification.create({ data: {
        userId: payment.order.customerId, type: 'PAYMENT_SUCCESS',
        title: 'Payment confirmed', message: `Payment for order ${payment.order.orderNumber} has been confirmed.`,
        href: `/orders/${payment.orderId}`,
      } });
    });
    return { accepted: true };
  }

  async verifyForCustomer(customerId: string, reference: string) {
    const payment = await this.prisma.payment.findFirst({ where: { provider: 'PAYSTACK', providerRef: reference, order: { customerId } } });
    if (!payment) throw new NotFoundException('Payment reference not found.');
    const result = await this.reconcile(reference);
    return { reference, status: result.accepted ? 'success' : 'pending' };
  }

  async handleWebhook(body: any, rawBody?: Buffer, modernSignature?: string, legacySignature?: string) {
    if (!rawBody) throw new UnauthorizedException('Payment webhook signature is missing.');

    // Prefer Paystack's timestamped webhook signing secret. Do not downgrade to
    // the legacy header when a modern signature was supplied but is invalid.
    if (modernSignature) {
      const signingSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
      if (!signingSecret?.startsWith('whsec_') || !this.verifyModernWebhookSignature(rawBody, modernSignature, signingSecret)) {
        throw new UnauthorizedException('Payment webhook signature is invalid.');
      }
    } else {
      const key = this.secret;
      if (!legacySignature || !/^[0-9a-f]{128}$/i.test(legacySignature)) {
        throw new UnauthorizedException('Payment webhook signature is missing or invalid.');
      }
      const expected = createHmac('sha512', key).update(rawBody).digest();
      const supplied = Buffer.from(legacySignature, 'hex');
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        throw new UnauthorizedException('Payment webhook signature is invalid.');
      }
    }

    if (body?.event === 'charge.success' && typeof body?.data?.reference === 'string') {
      await this.reconcile(body.data.reference);
    }
    return { received: true };
  }

  private verifyModernWebhookSignature(rawBody: Buffer, header: string, signingSecret: string): boolean {
    let timestamp: string | undefined;
    const signatures: string[] = [];
    for (const part of header.split(',')) {
      const separator = part.indexOf('=');
      if (separator < 1) continue;
      const key = part.slice(0, separator).trim();
      const value = part.slice(separator + 1).trim();
      if (key === 't') {
        if (timestamp !== undefined || !/^\\d+$/.test(value)) return false;
        timestamp = value;
      } else if (key === 'v1') {
        const colon = value.indexOf(':');
        if (colon < 1) continue;
        const signature = value.slice(colon + 1);
        if (/^[0-9a-f]{128}$/.test(signature)) signatures.push(signature);
      }
    }

    if (!timestamp || signatures.length === 0) return false;
    const signedAt = Number(timestamp);
    if (!Number.isSafeInteger(signedAt) || Math.abs(Math.floor(Date.now() / 1000) - signedAt) > 300) return false;

    const expected = createHmac('sha512', signingSecret)
      .update(timestamp + '.')
      .update(rawBody)
      .digest();
    return signatures.some(signature => {
      const supplied = Buffer.from(signature, 'hex');
      return supplied.length === expected.length && timingSafeEqual(supplied, expected);
    });
  }
}
