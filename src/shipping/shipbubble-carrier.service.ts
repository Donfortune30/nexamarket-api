import { BadGatewayException, BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import { VendorOrderStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type JsonObject = Record<string, any>;

@Injectable()
export class ShipbubbleCarrierService {
  private readonly base = 'https://api.shipbubble.com/v1';

  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private settings() {
    const key = this.config.get<string>('SHIPBUBBLE_API_KEY')?.trim();
    if (!key) throw new ServiceUnavailableException('Shipbubble is not connected. Configure SHIPBUBBLE_API_KEY in the protected environment manager.');
    return { key };
  }

  status() {
    const key = this.config.get<string>('SHIPBUBBLE_API_KEY')?.trim();
    const webhookSecret = this.config.get<string>('SHIPBUBBLE_WEBHOOK_SECRET')?.trim() || '';
    return {
      provider: 'SHIPBUBBLE',
      configured: Boolean(key),
      mode: key?.startsWith('sb_prod') ? 'live' : key?.startsWith('sb_sandbox') ? 'sandbox' : 'unknown',
      webhookConfigured: /^[A-Za-z0-9_-]{32,256}$/.test(webhookSecret),
      capabilities: ['address_validation', 'quotes', 'shipment_booking', 'shipment_tracking', 'shipment_status_webhooks'],
    };
  }

  private async request(path: string, method: 'GET' | 'POST', body?: JsonObject): Promise<JsonObject> {
    const { key } = this.settings();
    let response: Response;
    try {
      response = await fetch(this.base + path, {
        method,
        headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new BadGatewayException('Shipbubble could not be reached. No shipment action was recorded.');
    }
    const raw = await response.text();
    let result: JsonObject;
    try { result = raw ? JSON.parse(raw) : {}; } catch { throw new BadGatewayException('Shipbubble returned an unreadable response.'); }
    if (!response.ok || result.status === 'failed' || result.status === 'error') {
      const message = typeof result.message === 'string' ? result.message : 'Shipbubble rejected the request.';
      throw new BadGatewayException('Shipbubble request failed (' + response.status + '): ' + message.slice(0, 300));
    }
    return result;
  }

  async validateAddress(payload: JsonObject) {
    if (!payload || !['name', 'email', 'phone', 'address'].every(key => typeof payload[key] === 'string' && payload[key].trim())) {
      throw new BadRequestException('Recipient name, email, phone and full address are required for address validation.');
    }
    if (payload.email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(payload.email)) {
      throw new BadRequestException('A valid recipient email address is required.');
    }
    return this.request('/shipping/address/validate', 'POST', payload);
  }

  async quote(payload: JsonObject) {
    if (!payload || !Number.isSafeInteger(Number(payload.sender_address_code)) ||
        !Number.isSafeInteger(Number(payload.reciever_address_code))) {
      throw new BadRequestException('Validated sender_address_code and reciever_address_code are required. Validate both addresses with Shipbubble first.');
    }
    if (!Array.isArray(payload.package_items) || payload.package_items.length === 0) {
      throw new BadRequestException('At least one package item is required.');
    }
    if (!payload.package_dimension || !['length', 'width', 'height'].every(key => Number(payload.package_dimension[key]) > 0)) {
      throw new BadRequestException('Positive package dimensions in centimetres are required.');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(payload.pickup_date || ''))) {
      throw new BadRequestException('pickup_date must use YYYY-MM-DD format.');
    }
    return this.request('/shipping/fetch_rates', 'POST', payload);
  }

  async book(adminId: string, vendorOrderId: string, raw: JsonObject) {
    const order = await this.prisma.vendorOrder.findUnique({
      where: { id: vendorOrderId },
      select: { id: true, status: true, trackingNumber: true, order: { select: { paymentMethod: true, payment: { select: { status: true } } } } },
    });
    if (!order) throw new NotFoundException('Vendor order not found.');
    if (order.trackingNumber) throw new ConflictException('A carrier booking already exists for this vendor order.');
    const cod = order.order.paymentMethod === 'CASH_ON_DELIVERY';
    if (!cod && order.order.payment?.status !== 'SUCCESS') {
      throw new ConflictException('Shipment booking is allowed only after successful payment verification or for cash-on-delivery orders.');
    }
    if (order.status !== VendorOrderStatus.PENDING && order.status !== VendorOrderStatus.PROCESSING) {
      throw new ConflictException('Only pending or processing vendor orders can be booked for delivery.');
    }
    const requestToken = String(raw?.request_token || '').trim();
    const serviceCode = String(raw?.service_code || '').trim();
    const courierId = String(raw?.courier_id || '').trim();
    if (!requestToken || !serviceCode || !courierId) {
      throw new BadRequestException('request_token, service_code and courier_id from a valid Shipbubble rate quote are required.');
    }
    const result = await this.request('/shipping/labels', 'POST', {
      request_token: requestToken,
      service_code: serviceCode,
      courier_id: courierId,
      ...(raw.insurance_code ? { insurance_code: raw.insurance_code } : {}),
      is_cod_label: cod,
    });
    const shipment = result.data && typeof result.data === 'object' ? result.data : result;
    const orderId = String(shipment.order_id || '').trim();
    if (!orderId) throw new BadGatewayException('Shipbubble returned no shipment order ID. The marketplace order was not marked as shipped; reconcile the booking before retrying.');
    const providerStatus = String(shipment.status || '').toLowerCase();
    const trackingCode = String(shipment.courier?.tracking_code || orderId).trim();
    const trackingUrl = typeof shipment.tracking_url === 'string' ? shipment.tracking_url : null;
    const carrier = String(shipment.courier?.name ? 'Shipbubble (' + shipment.courier.name + ')' : 'Shipbubble').slice(0, 80);
    let nextStatus: VendorOrderStatus = order.status;
    if (providerStatus === 'completed') nextStatus = VendorOrderStatus.DELIVERED;
    else if (providerStatus === 'cancelled') nextStatus = VendorOrderStatus.CANCELLED;
    else if (['picked_up', 'in_transit'].includes(providerStatus)) nextStatus = VendorOrderStatus.SHIPPED;
    const now = new Date();
    await this.prisma.$transaction(async tx => {
      await tx.vendorOrder.update({
        where: { id: vendorOrderId },
        data: {
          carrierName: carrier,
          trackingNumber: orderId,
          trackingUrl,
          status: nextStatus,
          ...(nextStatus === VendorOrderStatus.SHIPPED || nextStatus === VendorOrderStatus.DELIVERED ? { shippedAt: now } : {}),
          ...(nextStatus === VendorOrderStatus.DELIVERED ? { deliveredAt: now } : {}),
        },
      });
      await tx.vendorOrderStatusHistory.create({
        data: {
          vendorOrderId,
          fromStatus: order.status,
          toStatus: nextStatus,
          actorRole: UserRole.ADMIN,
          changedById: adminId,
          note: 'Shipbubble shipment ' + orderId + ' created; carrier status: ' + (providerStatus || 'unknown') + '.',
        },
      });
    });
    return {
      booked: true,
      vendorOrderId,
      carrier,
      shipmentOrderId: orderId,
      trackingNumber: trackingCode,
      trackingUrl,
      providerStatus: providerStatus || 'unknown',
      marketplaceStatus: nextStatus,
      provider: result,
    };
  }

  async track(adminId: string, vendorOrderId: string) {
    const order = await this.prisma.vendorOrder.findUnique({
      where: { id: vendorOrderId },
      select: { id: true, status: true, trackingNumber: true, carrierName: true },
    });
    if (!order) throw new NotFoundException('Vendor order not found.');
    if (!order.trackingNumber || !order.carrierName?.toLowerCase().includes('shipbubble')) {
      throw new ConflictException('This vendor order has no Shipbubble shipment reference.');
    }
    const shipments: JsonObject[] = [];
    let page = 1;
    let hasNextPage = true;
    while (hasNextPage && page <= 10) {
      const result = await this.request('/shipping/labels?Page=' + page + '&PerPage=50', 'GET');
      const data = result.data && typeof result.data === 'object' ? result.data : result;
      if (Array.isArray(data.results)) shipments.push(...data.results);
      hasNextPage = Number(data.pagination?.next || 0) > 0;
      page += 1;
    }
    const shipment = shipments.find(item => String(item.order_id) === order.trackingNumber);
    if (!shipment) throw new NotFoundException('Shipbubble shipment was not found in the first 500 labels. Automatic webhooks remain the primary status update path.');
    const providerStatus = String(shipment.status || '').toLowerCase();
    const nextStatus = this.mapStatus(providerStatus, order.status);
    if (nextStatus && nextStatus !== order.status) {
      await this.recordStatus(vendorOrderId, order.status, nextStatus, adminId, 'Shipbubble tracking sync: ' + providerStatus);
    }
    return { vendorOrderId, trackingNumber: order.trackingNumber, carrier: order.carrierName, providerStatus: providerStatus || 'unknown', marketplaceStatus: nextStatus || order.status, updated: Boolean(nextStatus && nextStatus !== order.status), tracking: shipment };
  }

  private mapStatus(raw: string, current: VendorOrderStatus): VendorOrderStatus | null {
    if (current === VendorOrderStatus.DELIVERED || current === VendorOrderStatus.CANCELLED) return null;
    if (raw === 'completed') return VendorOrderStatus.DELIVERED;
    if (raw === 'cancelled') return VendorOrderStatus.CANCELLED;
    if (['picked_up', 'in_transit'].includes(raw)) return VendorOrderStatus.SHIPPED;
    if (raw === 'confirmed' && current === VendorOrderStatus.PENDING) return VendorOrderStatus.PROCESSING;
    return null;
  }

  private async recordStatus(vendorOrderId: string, fromStatus: VendorOrderStatus, toStatus: VendorOrderStatus, actorId: string, note: string) {
    const now = new Date();
    await this.prisma.$transaction(async tx => {
      await tx.vendorOrder.update({
        where: { id: vendorOrderId },
        data: { status: toStatus, ...(toStatus === VendorOrderStatus.SHIPPED || toStatus === VendorOrderStatus.DELIVERED ? { shippedAt: now } : {}), ...(toStatus === VendorOrderStatus.DELIVERED ? { deliveredAt: now } : {}) },
      });
      await tx.vendorOrderStatusHistory.create({
        data: { vendorOrderId, fromStatus, toStatus, actorRole: actorId === 'SHIPBUBBLE_WEBHOOK' ? 'CARRIER' : UserRole.ADMIN, changedById: actorId, note: note.slice(0, 240) },
      });
    });
  }

  async webhook(token: string, payload: JsonObject) {
    const expected = this.config.get<string>('SHIPBUBBLE_WEBHOOK_SECRET')?.trim() || '';
    if (!/^[A-Za-z0-9_-]{32,256}$/.test(expected) || token.length !== expected.length ||
        !timingSafeEqual(Buffer.from(token), Buffer.from(expected))) throw new NotFoundException('Webhook endpoint not found.');
    const orderId = String(payload?.order_id || '').trim();
    const providerStatus = String(payload?.status || payload?.status_code || '').toLowerCase().trim();
    if (!orderId || !providerStatus) throw new BadRequestException('Shipbubble webhook must include order_id and status.');
    const order = await this.prisma.vendorOrder.findFirst({
      where: { trackingNumber: orderId, carrierName: { contains: 'Shipbubble', mode: 'insensitive' } },
      select: { id: true, status: true },
    });
    if (!order) return { received: true, matched: false };
    const nextStatus = this.mapStatus(providerStatus, order.status);
    if (nextStatus && nextStatus !== order.status) await this.recordStatus(order.id, order.status, nextStatus, 'SHIPBUBBLE_WEBHOOK', 'Authenticated Shipbubble callback: ' + providerStatus);
    return { received: true, matched: true, vendorOrderId: order.id, providerStatus, marketplaceStatus: nextStatus || order.status, updated: Boolean(nextStatus && nextStatus !== order.status) };
  }
}
