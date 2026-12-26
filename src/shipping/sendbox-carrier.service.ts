import { BadGatewayException, BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import { VendorOrderStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type JsonObject = Record<string, any>;

@Injectable()
export class SendboxCarrierService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private settings() {
    const key = this.config.get<string>('SENDBOX_API_KEY')?.trim();
    if (!key) throw new ServiceUnavailableException('Sendbox is not connected. Add SENDBOX_API_KEY in the protected environment manager.');
    const base = (this.config.get<string>('SENDBOX_API_URL') || 'https://sandbox.staging.sendbox.co/shipping').trim().replace(/\/+$/, '');
    let parsed: URL;
    try { parsed = new URL(base); } catch { throw new ServiceUnavailableException('Sendbox API URL is invalid.'); }
    if (parsed.protocol !== 'https:' || !/(^|\.)sendbox\.co$/i.test(parsed.hostname)) {
      throw new ServiceUnavailableException('Sendbox API URL must use an HTTPS Sendbox host.');
    }
    return { key, base };
  }

  async status() {
    const configured = Boolean(this.config.get<string>('SENDBOX_API_KEY')?.trim());
    const baseUrl = (this.config.get<string>('SENDBOX_API_URL') || 'https://sandbox.staging.sendbox.co/shipping').trim();
    return { provider: 'SENDBOX', configured, webhookConfigured: (this.config.get<string>('SENDBOX_WEBHOOK_SECRET') || '').trim().length >= 32, mode: /sandbox|staging/i.test(baseUrl) ? 'sandbox' : 'live', baseUrl: configured ? baseUrl : null, capabilities: ['quotes', 'shipment_booking', 'shipment_tracking', 'shipment_status_webhooks'] };
  }

  private async request(path: string, method: 'GET' | 'POST', body?: JsonObject): Promise<JsonObject> {
    const { key, base } = this.settings();
    let response: Response;
    try {
      response = await fetch(base + path, {
        method,
        headers: { Authorization: key, 'Content-Type': 'application/json', Accept: 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new BadGatewayException('Sendbox could not be reached. No shipment action was recorded.');
    }
    const raw = await response.text();
    let result: JsonObject = {};
    try { result = raw ? JSON.parse(raw) : {}; } catch { throw new BadGatewayException('Sendbox returned an unreadable response.'); }
    if (!response.ok) {
      const message = typeof result.message === 'string' ? result.message : 'Sendbox rejected the request.';
      throw new BadGatewayException('Sendbox request failed (' + response.status + '): ' + message.slice(0, 300));
    }
    return result;
  }

  private validateShipment(payload: JsonObject) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new BadRequestException('A shipment payload is required.');
    if (!payload.origin || typeof payload.origin !== 'object' || !payload.destination || typeof payload.destination !== 'object') {
      throw new BadRequestException('Shipment origin and destination are required.');
    }
    if (!Array.isArray(payload.items) || payload.items.length === 0) throw new BadRequestException('At least one shipment item is required.');
    if (!Number.isFinite(Number(payload.weight)) || Number(payload.weight) <= 0) throw new BadRequestException('A positive package weight is required.');
    if (!payload.currency) payload.currency = 'NGN';
    if (!payload.channel_code) payload.channel_code = 'api';
    if (!payload.region) payload.region = 'NG';
    if (!payload.service_type) payload.service_type = 'local';
    if (!payload.service_code) payload.service_code = 'local';
    return payload;
  }

  async quote(payload: JsonObject) {
    return this.request('/shipment_delivery_quote', 'POST', this.validateShipment({ ...payload }));
  }

  async book(adminId: string, vendorOrderId: string, rawPayload: JsonObject) {
    if (!vendorOrderId?.trim()) throw new BadRequestException('Vendor order ID is required.');
    const vendorOrder = await this.prisma.vendorOrder.findUnique({
      where: { id: vendorOrderId },
      select: { id: true, status: true, carrierName: true, trackingNumber: true, trackingUrl: true, order: { select: { paymentMethod: true, payment: { select: { status: true } } } } },
    });
    if (!vendorOrder) throw new NotFoundException('Vendor order not found.');
    if (vendorOrder.trackingNumber) throw new ConflictException('A carrier booking already exists for this vendor order.');
    const isCashOnDelivery = vendorOrder.order.paymentMethod === 'CASH_ON_DELIVERY';
    const paymentConfirmed = vendorOrder.order.payment?.status === 'SUCCESS';
    if (!isCashOnDelivery && !paymentConfirmed) {
      throw new ConflictException('Shipment booking is allowed only after successful payment verification or for cash-on-delivery orders.');
    }
    if (vendorOrder.status !== VendorOrderStatus.PROCESSING && vendorOrder.status !== VendorOrderStatus.PENDING) {
      throw new ConflictException('Only pending or processing vendor orders can be booked for delivery.');
    }
    const payload = this.validateShipment({ ...rawPayload });
    const webhookSecret = this.config.get<string>('SENDBOX_WEBHOOK_SECRET')?.trim();
    if (webhookSecret) {
      if (!/^[A-Za-z0-9_-]{32,256}$/.test(webhookSecret)) throw new ServiceUnavailableException('SENDBOX_WEBHOOK_SECRET must be 32 to 256 URL-safe random characters.');
      const webhookBase = (this.config.get<string>('SENDBOX_WEBHOOK_BASE_URL') || 'https://nexamarket-api.onrender.com/api/v1/shipping/webhooks/sendbox').trim().replace(/\\/+$/, '');
      let callback: URL;
      try { callback = new URL(webhookBase); } catch { throw new ServiceUnavailableException('SENDBOX_WEBHOOK_BASE_URL is invalid.'); }
      if (callback.protocol !== 'https:' || callback.search || callback.hash) throw new ServiceUnavailableException('Sendbox webhook base URL must be HTTPS without query or fragment parameters.');
      payload.callback_url = webhookBase + '/' + encodeURIComponent(webhookSecret);
    }
    const result = await this.request('/shipments', 'POST', payload);
    const shipment = result.data && typeof result.data === 'object' ? result.data : result;
    const code = String(shipment.code || shipment.tracking_code || shipment.trackingNumber || '').trim();
    if (!code) throw new BadGatewayException('Sendbox accepted no usable tracking code. The order was not marked as shipped; reconcile this booking in Sendbox before retrying.');
    const carrier = String(shipment.courier?.name ? 'Sendbox (' + shipment.courier.name + ')' : shipment.owner || 'Sendbox').slice(0, 80);
    const trackingUrl = typeof shipment.tracking_url === 'string' ? shipment.tracking_url : typeof shipment.trackingUrl === 'string' ? shipment.trackingUrl : null;
    const estimated = shipment.estimated_delivery || shipment.estimatedDeliveryAt;
    const estimatedDeliveryAt = estimated && !Number.isNaN(Date.parse(estimated)) ? new Date(estimated) : null;
    const providerStatus = String(shipment.status_code || shipment.status?.code || shipment.status?.name || '').toLowerCase();
    let nextStatus: VendorOrderStatus = vendorOrder.status;
    if (providerStatus.includes('deliver') || providerStatus.includes('completed')) nextStatus = VendorOrderStatus.DELIVERED;
    else if (providerStatus.includes('cancel') || providerStatus.includes('return')) nextStatus = VendorOrderStatus.CANCELLED;
    else if (['picked_up', 'pickup_started', 'pickup_completed', 'in_delivery', 'in_transit', 'shipped', 'dispatched', 'arrived'].some(value => providerStatus.includes(value))) nextStatus = VendorOrderStatus.SHIPPED;
    const shippedAt = nextStatus === VendorOrderStatus.SHIPPED || nextStatus === VendorOrderStatus.DELIVERED ? new Date() : null;
    const deliveredAt = nextStatus === VendorOrderStatus.DELIVERED ? new Date() : null;
    const note = providerStatus === 'drafted'
      ? 'Sendbox created a draft shipment (' + code + '). Fund the Sendbox wallet, then refresh tracking before marking this order as shipped.'
      : 'Sendbox shipment reference created (' + code + '); carrier status: ' + (providerStatus || 'unknown') + '.';
    await this.prisma.$transaction(async tx => {
      await tx.vendorOrder.update({
        where: { id: vendorOrderId },
        data: {
          carrierName: carrier, trackingNumber: code, trackingUrl,
          ...(shippedAt ? { shippedAt } : {}),
          ...(deliveredAt ? { deliveredAt } : {}),
          ...(estimatedDeliveryAt ? { estimatedDeliveryAt } : {}),
          status: nextStatus,
        },
      });
      await tx.vendorOrderStatusHistory.create({
        data: { vendorOrderId, fromStatus: vendorOrder.status, toStatus: nextStatus, actorRole: UserRole.ADMIN, changedById: adminId, note },
      });
    });
    return {
      booked: true, vendorOrderId, carrier, trackingNumber: code, trackingUrl,
      estimatedDeliveryAt, providerStatus: providerStatus || 'unknown',
      marketplaceStatus: nextStatus,
      requiresWalletFunding: providerStatus === 'drafted',
      provider: result,
    };
  }

  async webhook(token: string, rawPayload: JsonObject) {
    const expected = this.config.get<string>('SENDBOX_WEBHOOK_SECRET')?.trim() || '';
    const supplied = String(token || '');
    if (!/^[A-Za-z0-9_-]{32,256}$/.test(expected) || supplied.length !== expected.length ||
        !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
      throw new NotFoundException('Webhook endpoint not found.');
    }
    const payload = rawPayload?.data && typeof rawPayload.data === 'object' ? rawPayload.data : rawPayload;
    const code = String(payload?.code || payload?.tracking_code || payload?.trackingNumber || '').trim();
    const rawStatus = String(payload?.status_code || payload?.status?.code || payload?.status?.name || '').toLowerCase().trim();
    if (!code || !rawStatus) throw new BadRequestException('Sendbox webhook must include a tracking code and status.');
    const order = await this.prisma.vendorOrder.findFirst({
      where: { trackingNumber: code, carrierName: { contains: 'Sendbox', mode: 'insensitive' } },
      select: { id: true, status: true, trackingNumber: true },
    });
    if (!order) return { received: true, matched: false };
    let nextStatus: VendorOrderStatus | null = null;
    if (rawStatus.includes('deliver') || rawStatus.includes('completed')) nextStatus = VendorOrderStatus.DELIVERED;
    else if (rawStatus.includes('cancel') || rawStatus.includes('return')) nextStatus = VendorOrderStatus.CANCELLED;
    else if (['picked_up', 'pickup_started', 'pickup_completed', 'in_delivery', 'in_transit', 'shipped', 'dispatched', 'arrived'].some(value => rawStatus.includes(value))) nextStatus = VendorOrderStatus.SHIPPED;
    else if (rawStatus === 'processing' && order.status === VendorOrderStatus.PENDING) nextStatus = VendorOrderStatus.PROCESSING;
    if (order.status === VendorOrderStatus.DELIVERED || order.status === VendorOrderStatus.CANCELLED) nextStatus = null;
    if (nextStatus && nextStatus !== order.status) {
      await this.prisma.$transaction(async tx => {
        await tx.vendorOrder.update({
          where: { id: order.id },
          data: {
            status: nextStatus!,
            ...((nextStatus === VendorOrderStatus.SHIPPED || nextStatus === VendorOrderStatus.DELIVERED) ? { shippedAt: new Date() } : {}),
            ...(nextStatus === VendorOrderStatus.DELIVERED ? { deliveredAt: new Date() } : {}),
          },
        });
        await tx.vendorOrderStatusHistory.create({
          data: { vendorOrderId: order.id, fromStatus: order.status, toStatus: nextStatus!, actorRole: 'CARRIER', changedById: 'SENDBOX_WEBHOOK', note: 'Authenticated Sendbox callback: ' + rawStatus.slice(0, 120) },
        });
      });
    }
    return { received: true, matched: true, vendorOrderId: order.id, providerStatus: rawStatus, marketplaceStatus: nextStatus || order.status, updated: Boolean(nextStatus && nextStatus !== order.status) };
  }

  async track(adminId: string, vendorOrderId: string) {
    const order = await this.prisma.vendorOrder.findUnique({ where: { id: vendorOrderId }, select: { id: true, status: true, trackingNumber: true, carrierName: true } });
    if (!order) throw new NotFoundException('Vendor order not found.');
    if (!order.trackingNumber) throw new ConflictException('This vendor order has no carrier tracking number.');
    const result = await this.request('/tracking', 'POST', { code: order.trackingNumber });
    const shipment = result.data && typeof result.data === 'object' ? result.data : result;
    const rawStatus = String(shipment.status_code || shipment.status?.code || shipment.status?.name || '').toLowerCase();
    let nextStatus: VendorOrderStatus | null = null;
    if (rawStatus.includes('deliver') || rawStatus.includes('completed')) nextStatus = VendorOrderStatus.DELIVERED;
    else if (rawStatus.includes('cancel') || rawStatus.includes('return')) nextStatus = VendorOrderStatus.CANCELLED;
    else if (['picked_up', 'pickup_started', 'pickup_completed', 'in_delivery', 'in_transit', 'shipped', 'dispatched', 'arrived'].some(s => rawStatus.includes(s))) nextStatus = VendorOrderStatus.SHIPPED;
    if (order.status === VendorOrderStatus.DELIVERED || order.status === VendorOrderStatus.CANCELLED) nextStatus = null;
    if (nextStatus && nextStatus !== order.status) {
      await this.prisma.$transaction(async tx => {
        await tx.vendorOrder.update({
          where: { id: vendorOrderId },
          data: { status: nextStatus!, ...(nextStatus === VendorOrderStatus.DELIVERED ? { deliveredAt: new Date() } : {}) },
        });
        await tx.vendorOrderStatusHistory.create({
          data: { vendorOrderId, fromStatus: order.status, toStatus: nextStatus!, actorRole: UserRole.ADMIN, changedById: adminId, note: 'Sendbox tracking sync: ' + rawStatus.slice(0, 120) },
        });
      });
    }
    return { vendorOrderId, trackingNumber: order.trackingNumber, carrier: order.carrierName, providerStatus: rawStatus || 'unknown', marketplaceStatus: nextStatus || order.status, updated: Boolean(nextStatus && nextStatus !== order.status), tracking: result };
  }
}
