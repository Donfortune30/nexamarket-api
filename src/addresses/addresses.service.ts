import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AddressDto } from './dto/address.dto';

@Injectable()
export class AddressesService {
  constructor(private readonly prisma: PrismaService) {}

  list(userId: string) {
    return this.prisma.customerAddress.findMany({ where: { userId }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] });
  }

  async create(userId: string, dto: AddressDto) {
    return this.prisma.$transaction(async tx => {
      const count = await tx.customerAddress.count({ where: { userId } });
      if (count >= 10) throw new BadRequestException('You can save up to 10 delivery addresses.');
      const makeDefault = dto.isDefault === true || count === 0;
      if (makeDefault) await tx.customerAddress.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
      return tx.customerAddress.create({ data: {
        userId, label: dto.label?.trim() || 'Home', fullName: dto.fullName.trim(), phone: dto.phone.trim(),
        addressLine1: dto.addressLine1.trim(), addressLine2: dto.addressLine2?.trim() || null,
        city: dto.city.trim(), state: dto.state.trim(), postalCode: dto.postalCode?.trim() || null,
        country: dto.country?.trim() || 'Nigeria', deliveryInstructions: dto.deliveryInstructions?.trim() || null,
        isDefault: makeDefault,
      } });
    });
  }

  async update(userId: string, id: string, dto: AddressDto) {
    return this.prisma.$transaction(async tx => {
      const current = await tx.customerAddress.findFirst({ where: { id, userId }, select: { id: true, isDefault: true } });
      if (!current) throw new NotFoundException('Delivery address not found.');
      if (dto.isDefault === true) await tx.customerAddress.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
      return tx.customerAddress.update({ where: { id }, data: {
        ...(dto.label !== undefined ? { label: dto.label.trim() || 'Home' } : {}),
        ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone.trim() } : {}),
        ...(dto.addressLine1 !== undefined ? { addressLine1: dto.addressLine1.trim() } : {}),
        ...(dto.addressLine2 !== undefined ? { addressLine2: dto.addressLine2.trim() || null } : {}),
        ...(dto.city !== undefined ? { city: dto.city.trim() } : {}),
        ...(dto.state !== undefined ? { state: dto.state.trim() } : {}),
        ...(dto.postalCode !== undefined ? { postalCode: dto.postalCode.trim() || null } : {}),
        ...(dto.country !== undefined ? { country: dto.country.trim() || 'Nigeria' } : {}),
        ...(dto.deliveryInstructions !== undefined ? { deliveryInstructions: dto.deliveryInstructions.trim() || null } : {}),
        ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
      } });
    });
  }

  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async tx => {
      const current = await tx.customerAddress.findFirst({ where: { id, userId } });
      if (!current) throw new NotFoundException('Delivery address not found.');
      await tx.customerAddress.delete({ where: { id } });
      if (current.isDefault) {
        const next = await tx.customerAddress.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' }, select: { id: true } });
        if (next) await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } });
      }
      return { success: true };
    });
  }

  async setDefault(userId: string, id: string) {
    return this.prisma.$transaction(async tx => {
      const address = await tx.customerAddress.findFirst({ where: { id, userId }, select: { id: true } });
      if (!address) throw new NotFoundException('Delivery address not found.');
      await tx.customerAddress.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
      return tx.customerAddress.update({ where: { id }, data: { isDefault: true } });
    });
  }
}
