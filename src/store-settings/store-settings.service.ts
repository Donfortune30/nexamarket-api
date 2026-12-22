import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateStoreSettingsDto } from './update-store-settings.dto';

const PUBLIC_FIELDS = { id: true, storeName: true, tagline: true, description: true, supportEmail: true, supportPhone: true, logoUrl: true, announcement: true, bankName: true, bankAccountName: true, bankAccountNumber: true, bankTransferInstructions: true, updatedAt: true } as const;
const ADMIN_FIELDS = { ...PUBLIC_FIELDS, platformCommissionPercent: true } as const;

@Injectable()
export class StoreSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getPublic() {
    const settings = await this.prisma.storeSettings.findUnique({ where: { id: 'default' }, select: PUBLIC_FIELDS });
    return settings ?? { id: 'default', storeName: 'NexaMarket', tagline: 'Discover products from independent sellers', description: null, supportEmail: null, supportPhone: null, logoUrl: null, announcement: null, bankName: null, bankAccountName: null, bankAccountNumber: null, bankTransferInstructions: null, updatedAt: null };
  }

  async getAdmin() {
    const settings = await this.prisma.storeSettings.findUnique({ where: { id: 'default' }, select: ADMIN_FIELDS });
    return settings ?? { ...(await this.getPublic()), platformCommissionPercent: null };
  }

  async update(adminId: string, dto: UpdateStoreSettingsDto) {
    const clean = Object.fromEntries(Object.entries(dto).map(([key, value]) => [key, typeof value === 'string' ? (value.trim() || null) : value]));
    const settings = await this.prisma.storeSettings.upsert({
      where: { id: 'default' },
      create: { id: 'default', storeName: dto.storeName.trim(), tagline: dto.tagline.trim(), description: clean.description as string | null, supportEmail: clean.supportEmail as string | null, supportPhone: clean.supportPhone as string | null, logoUrl: clean.logoUrl as string | null, announcement: clean.announcement as string | null, bankName: clean.bankName as string | null, bankAccountName: clean.bankAccountName as string | null, bankAccountNumber: clean.bankAccountNumber as string | null, bankTransferInstructions: clean.bankTransferInstructions as string | null, platformCommissionPercent: dto.platformCommissionPercent ?? null, updatedById: adminId },
      update: { ...clean, storeName: dto.storeName.trim(), tagline: dto.tagline.trim(), updatedById: adminId },
      select: ADMIN_FIELDS,
    });
    return settings;
  }
}
