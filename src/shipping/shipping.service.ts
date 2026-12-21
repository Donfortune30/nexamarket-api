import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SaveShippingRateDto } from './dto/save-shipping-rate.dto';
import { normalizeShippingState } from './shipping-destination';

@Injectable()
export class ShippingService {
  constructor(private readonly prisma: PrismaService) {}

  private clean(value: string) { return value.trim().replace(/\\s+/g, ' '); }

  async quote(country: string, state: string, city?: string) {
    if (!country?.trim() || !state?.trim()) throw new BadRequestException('Country and state are required to check delivery.');
    const where = { country: { equals: this.clean(country), mode: 'insensitive' as const }, state: { equals: normalizeShippingState(country, this.clean(state)), mode: 'insensitive' as const }, isActive: true };
    const cityRate = city?.trim() ? await this.prisma.shippingRate.findFirst({ where: { ...where, city: { equals: this.clean(city), mode: 'insensitive' } }, orderBy: { fee: 'asc' } }) : null;
    const rates = cityRate ? [cityRate] : await this.prisma.shippingRate.findMany({ where: { ...where, city: null }, orderBy: [{ fee: 'asc' }, { methodName: 'asc' }] });
    return { available: rates.length > 0, country: this.clean(country), state: normalizeShippingState(country, this.clean(state)), city: city?.trim() || null, methods: rates.map(rate => ({ id: rate.id, methodName: rate.methodName, fee: rate.fee, currency: rate.currency, minDeliveryDays: rate.minDeliveryDays, maxDeliveryDays: rate.maxDeliveryDays })) };
  }

  listAdmin() { return this.prisma.shippingRate.findMany({ orderBy: [{ country: 'asc' }, { state: 'asc' }, { city: 'asc' }, { methodName: 'asc' }] }); }

  async create(adminId: string, dto: SaveShippingRateDto) {
    this.validateRange(dto);
    const data = this.toData(dto);
    const duplicate = await this.prisma.shippingRate.findFirst({ where: { country: { equals: data.country, mode: 'insensitive' }, state: { equals: data.state, mode: 'insensitive' }, city: data.city ? { equals: data.city, mode: 'insensitive' } : null, methodName: { equals: data.methodName, mode: 'insensitive' } } });
    if (duplicate) throw new ConflictException('A delivery rate already exists for this destination and method. Edit the existing rate instead.');
    return this.prisma.shippingRate.create({ data: { ...data, createdById: adminId, updatedById: adminId } });
  }

  async update(adminId: string, id: string, dto: SaveShippingRateDto) {
    this.validateRange(dto);
    const existing = await this.prisma.shippingRate.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Delivery rate not found.');
    const data = this.toData(dto);
    const duplicate = await this.prisma.shippingRate.findFirst({ where: { id: { not: id }, country: { equals: data.country, mode: 'insensitive' }, state: { equals: data.state, mode: 'insensitive' }, city: data.city ? { equals: data.city, mode: 'insensitive' } : null, methodName: { equals: data.methodName, mode: 'insensitive' } } });
    if (duplicate) throw new ConflictException('Another delivery rate already uses this destination and method.');
    return this.prisma.shippingRate.update({ where: { id }, data: { ...data, updatedById: adminId } });
  }

  async deactivate(id: string) {
    const existing = await this.prisma.shippingRate.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException('Delivery rate not found.');
    return this.prisma.shippingRate.update({ where: { id }, data: { isActive: false } });
  }

  private validateRange(dto: SaveShippingRateDto) {
    if ((dto.minDeliveryDays ?? 1) > (dto.maxDeliveryDays ?? 5)) throw new BadRequestException('Maximum delivery days must be greater than or equal to minimum delivery days.');
  }

  private toData(dto: SaveShippingRateDto) {
    return {
      country: this.clean(dto.country), state: this.clean(dto.state), city: dto.city?.trim() ? this.clean(dto.city) : null,
      methodName: this.clean(dto.methodName), fee: new Prisma.Decimal(dto.fee), currency: (dto.currency || 'NGN').toUpperCase(),
      minDeliveryDays: dto.minDeliveryDays ?? 1, maxDeliveryDays: dto.maxDeliveryDays ?? 5, isActive: dto.isActive ?? true,
    };
  }
}
