import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole, VendorStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ApplyVendorDto } from './dto/apply-vendor.dto';
import { ReviewVendorDto } from './dto/review-vendor.dto';

const vendorOwnerSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class VendorsService {
  constructor(private readonly prisma: PrismaService) {}

  async apply(userId: string, dto: ApplyVendorDto) {
    const existing = await this.prisma.vendor.findUnique({ where: { ownerId: userId } });
    if (existing) {
      throw new ConflictException('A vendor application already exists for this account.');
    }

    const baseSlug = dto.storeName
      .trim()
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 70);
    const slug = `${baseSlug || 'store'}-${randomBytes(3).toString('hex')}`;

    try {
      const vendor = await this.prisma.vendor.create({
        data: {
          ownerId: userId,
          name: dto.storeName.trim(),
          slug,
          description: dto.description?.trim() || null,
          businessType: dto.businessType.trim(),
          businessAddress: dto.businessAddress.trim(),
          contactPhone: dto.contactPhone.trim(),
          contactEmail: dto.contactEmail.trim().toLowerCase(),
          termsAcceptedAt: new Date(),
          status: VendorStatus.PENDING,
        },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          createdAt: true,
        },
      });
      return {
        message: 'Your vendor application has been submitted for review.',
        vendor,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A store with these details already exists. Please try again.');
      }
      throw error;
    }
  }

  async getMine(userId: string) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { ownerId: userId },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        businessType: true,
        businessAddress: true,
        contactPhone: true,
        contactEmail: true,
        status: true,
        reviewNote: true,
        reviewedAt: true,
        createdAt: true,
      },
    });
    if (!vendor) throw new NotFoundException('No vendor application was found for this account.');
    return vendor;
  }

  async listApplications(status?: string) {
    const where: Prisma.VendorWhereInput = {};
    if (status) {
      if (!Object.values(VendorStatus).includes(status as VendorStatus)) {
        throw new BadRequestException('Invalid vendor application status.');
      }
      where.status = status as VendorStatus;
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.vendor.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          name: true,
          slug: true,
          businessType: true,
          businessAddress: true,
          contactPhone: true,
          contactEmail: true,
          status: true,
          reviewNote: true,
          createdAt: true,
          owner: { select: vendorOwnerSelect },
        },
      }),
      this.prisma.vendor.count({ where }),
    ]);
    return { items, total, limit: 50 };
  }

  async review(adminId: string, vendorId: string, dto: ReviewVendorDto) {
    const current = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
      select: { id: true, status: true },
    });
    if (!current) throw new NotFoundException('Vendor application not found.');
    if (current.status !== VendorStatus.PENDING) {
      throw new ConflictException('Only pending vendor applications can be reviewed.');
    }

    const nextStatus = dto.status as VendorStatus;
    const vendor = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.vendor.updateMany({
        where: { id: vendorId, status: VendorStatus.PENDING },
        data: {
          status: nextStatus,
          reviewNote: dto.reviewNote?.trim() || null,
          reviewedAt: new Date(),
          reviewedById: adminId,
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('This vendor application has already been reviewed.');
      }

      const updated = await tx.vendor.findUniqueOrThrow({
        where: { id: vendorId },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          reviewNote: true,
          reviewedAt: true,
          ownerId: true,
        },
      });
      if (nextStatus === VendorStatus.APPROVED) {
        await tx.user.update({
          where: { id: updated.ownerId },
          data: { role: UserRole.VENDOR },
        });
      }
      return updated;
    });

    return {
      message: nextStatus === VendorStatus.APPROVED
        ? 'Vendor application approved.'
        : 'Vendor application rejected.',
      vendor,
    };
  }
}
