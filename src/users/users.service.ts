import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProductStatus, UserRole, VendorStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ManageCustomerStatusDto } from './dto/manage-customer-status.dto';
import { UpdateCustomerProfileDto } from './dto/update-customer-profile.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async updateOwnProfile(userId: string, dto: UpdateCustomerProfileDto) {
    const current = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, isActive: true } });
    if (!current || !current.isActive) throw new NotFoundException('Account not found.');
    if (current.role !== UserRole.CUSTOMER && current.role !== UserRole.VENDOR) {
      throw new ForbiddenException('This profile cannot be changed through customer account settings.');
    }
    let avatarUrl: string | null | undefined = dto.avatarUrl;
    if (avatarUrl) {
      try {
        const parsed = new URL(avatarUrl);
        const expectedPrefix = `/storage/v1/object/public/product-images/profiles/${userId}/`;
        if (parsed.origin !== 'https://lehjexrkqzqrexkwcgks.supabase.co' || !parsed.pathname.startsWith(expectedPrefix) || !/\\.(jpg|png|webp|avif)$/i.test(parsed.pathname) || parsed.search || parsed.hash) {
          throw new Error('Invalid profile image URL.');
        }
      } catch {
        throw new BadRequestException('Choose a profile photo uploaded to your NexaMarket account.');
      }
    }
    try {
      const user = await this.prisma.user.update({
        where: { id: userId },
        data: {
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          ...(avatarUrl !== undefined ? { avatarUrl } : {}),
        },
        select: { id: true, email: true, phone: true, firstName: true, lastName: true, role: true, avatarUrl: true },
      });
      return { message: 'Your profile has been updated.', user };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('That phone number is already assigned to another account.');
      }
      throw error;
    }
  }

  async customerRegistrationSummary() {
    const [total, sellersTotal] = await Promise.all([
      this.prisma.user.count({ where: { role: UserRole.CUSTOMER, deletedAt: null } }),
      this.prisma.user.count({ where: { role: UserRole.VENDOR, deletedAt: null } }),
    ]);
    return { total, sellersTotal };
  }

  async listCustomers(query?: string, status?: string, pageValue?: string, role?: string) {
    if (status && !['ACTIVE', 'SUSPENDED'].includes(status)) throw new BadRequestException('Invalid account status.');
    if (role && !['ALL', 'CUSTOMER', 'VENDOR'].includes(role)) throw new BadRequestException('Invalid account type.');
    const parsedPage = Number(pageValue ?? 1);
    const page = Number.isInteger(parsedPage) && parsedPage > 0 ? Math.min(parsedPage, 100000) : 1;
    const limit = 25;
    const term = query?.trim().slice(0, 100);
    const where: Prisma.UserWhereInput = {
      role: role === 'CUSTOMER' ? UserRole.CUSTOMER : role === 'VENDOR' ? UserRole.VENDOR : { in: [UserRole.CUSTOMER, UserRole.VENDOR] },
      deletedAt: null,
      ...(status ? { isActive: status === 'ACTIVE' } : {}),
      ...(term ? { OR: [
        { email: { contains: term, mode: 'insensitive' } },
        { firstName: { contains: term, mode: 'insensitive' } },
        { lastName: { contains: term, mode: 'insensitive' } },
        { phone: { contains: term, mode: 'insensitive' } },
      ] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        select: {
          id: true, email: true, phone: true, firstName: true, lastName: true,
          role: true, isActive: true, deletedAt: true, emailVerifiedAt: true, createdAt: true,
          _count: { select: { orders: true } },
          vendor: { select: { id: true, name: true, status: true } },
          statusHistory: { orderBy: { createdAt: 'desc' }, take: 8, select: {
            id: true, fromActive: true, toActive: true, note: true, changedById: true, createdAt: true,
          } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }


  async deleteCustomerAccount(adminId: string, userId: string, confirmation: string) {
    if (adminId === userId) throw new ForbiddenException('You cannot delete your own administrator account.');
    const current = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, isActive: true, deletedAt: true },
    });
    if (!current) throw new NotFoundException('Customer or seller account not found.');
    if (current.role === UserRole.ADMIN) throw new ForbiddenException('Administrator accounts cannot be deleted through customer management.');
    if (current.role !== UserRole.CUSTOMER && current.role !== UserRole.VENDOR) {
      throw new ForbiddenException('This account is not eligible for deletion.');
    }
    if (current.deletedAt) throw new ConflictException('This account has already been deleted.');
    if (typeof confirmation !== 'string' || confirmation.trim().toLowerCase() !== current.email.toLowerCase()) {
      throw new BadRequestException('Type the account email address exactly to confirm deletion.');
    }

    const deletedAt = new Date();
    const anonymisedEmail = `deleted+${current.id}@deleted.nexamarket.invalid`;
    try {
      await this.prisma.$transaction(async tx => {
        const changed = await tx.user.updateMany({
          where: { id: userId, role: current.role, deletedAt: null },
          data: {
            email: anonymisedEmail,
            phone: null,
            phoneVerifiedAt: null,
            emailVerifiedAt: null,
            firstName: 'Deleted',
            lastName: 'Account',
            passwordHash: randomBytes(48).toString('hex'),
            authVersion: { increment: 1 },
            isActive: false,
            deletedAt,
            referralCode: null,
            referredById: null,
          },
        });
        if (changed.count !== 1) throw new ConflictException('This account changed while you were working. Refresh and try again.');

        await Promise.all([
          tx.authSession.deleteMany({ where: { userId } }),
          tx.passwordResetToken.deleteMany({ where: { userId } }),
          tx.emailVerificationToken.deleteMany({ where: { userId } }),
          tx.phoneVerificationChallenge.deleteMany({ where: { userId } }),
          tx.customerAddress.deleteMany({ where: { userId } }),
          tx.cart.deleteMany({ where: { userId } }),
          tx.wishlistItem.deleteMany({ where: { userId } }),
          tx.notification.deleteMany({ where: { userId } }),
        ]);

        const vendor = await tx.vendor.findUnique({ where: { ownerId: userId }, select: { id: true } });
        if (vendor) {
          await tx.vendor.update({
            where: { id: vendor.id },
            data: {
              name: 'Deleted seller account',
              slug: `deleted-${vendor.id}`,
              description: null,
              businessType: 'Closed',
              businessAddress: 'Removed',
              contactPhone: 'Removed',
              contactEmail: `deleted+${vendor.id}@deleted.nexamarket.invalid`,
              status: VendorStatus.SUSPENDED,
            },
          });
          await tx.product.updateMany({ where: { vendorId: vendor.id }, data: { status: ProductStatus.ARCHIVED } });
          await tx.vendorPayoutAccount.deleteMany({ where: { vendorId: vendor.id } });
          await tx.vendorBusinessVerification.updateMany({
            where: { vendorId: vendor.id },
            data: {
              legalBusinessName: 'Removed',
              cacRegistrationNumber: 'REMOVED',
              businessAddress: 'Removed',
              documentPath: null,
            },
          });
        }

        await tx.customerStatusHistory.create({
          data: {
            userId,
            fromActive: current.isActive,
            toActive: false,
            note: `Account deleted; login identifiers released for reuse and personal data anonymised by administrator ${adminId}.`,
            changedById: adminId,
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return {
        message: current.role === UserRole.VENDOR
          ? 'Seller account deleted. The original email and phone number are available for a new registration. Verification must be completed again. Financial and order records were retained.'
          : 'Customer account deleted. The original email and phone number are available for a new registration. Verification must be completed again. Order and financial records were retained.',
        deleted: true,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('The account is being updated. Refresh and try again.');
      }
      throw error;
    }
  }

  async updateCustomerProfile(adminId: string, userId: string, dto: UpdateCustomerProfileDto) {
    if (adminId === userId) throw new ForbiddenException('Administrator accounts cannot be edited through customer controls.');
    const current = await this.prisma.user.findUnique({
      where: { id: userId }, select: { id: true, role: true, isActive: true, deletedAt: true },
    });
    if (!current) throw new NotFoundException('Customer account not found.');
    if (current.deletedAt) throw new ConflictException('This account has been deleted and cannot be changed.');
    if (current.role === UserRole.ADMIN) throw new ForbiddenException('Administrator accounts cannot be edited through customer controls.');
    if (current.role !== UserRole.CUSTOMER && current.role !== UserRole.VENDOR) {
      throw new ForbiddenException('This account is not eligible for customer profile management.');
    }
    try {
      const user = await this.prisma.user.update({
        where: { id: userId },
        data: {
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
        },
        select: { id: true, email: true, phone: true, firstName: true, lastName: true, role: true, isActive: true },
      });
      return { message: 'Customer profile updated.', user };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('That phone number is already assigned to another account.');
      }
      throw error;
    }
  }

  async changeCustomerStatus(adminId: string, userId: string, dto: ManageCustomerStatusDto) {
    if (adminId === userId) throw new ForbiddenException('You cannot suspend or deactivate your own administrator session.');
    const current = await this.prisma.user.findUnique({
      where: { id: userId }, select: { id: true, role: true, isActive: true, email: true, deletedAt: true },
    });
    if (!current) throw new NotFoundException('Customer account not found.');
    if (current.deletedAt) throw new ConflictException('This account has been deleted and cannot be changed.');
    if (current.role === UserRole.ADMIN) throw new ForbiddenException('Administrator accounts cannot be managed through customer controls.');
    if (current.role !== UserRole.CUSTOMER && current.role !== UserRole.VENDOR) {
      throw new ForbiddenException('This account is not eligible for customer account management.');
    }
    const nextActive = dto.status === 'ACTIVE';
    if (current.isActive === nextActive) throw new ConflictException('The customer account already has this status.');
    const note = dto.note?.trim() || null;
    try {
      const updated = await this.prisma.$transaction(async tx => {
        const changed = await tx.user.updateMany({
          where: { id: userId, role: current.role, isActive: current.isActive },
          data: { isActive: nextActive },
        });
        if (changed.count !== 1) throw new ConflictException('This account changed while you were working. Refresh and try again.');
        await tx.customerStatusHistory.create({ data: {
          userId, fromActive: current.isActive, toActive: nextActive, note, changedById: adminId,
        }});
        if (!nextActive) {
          await tx.notification.create({ data: {
            userId, type: 'ACCOUNT_SUSPENDED', title: 'Account access suspended',
            message: note || 'Your marketplace account has been suspended. Contact marketplace support for assistance.',
          }});
      } else {
          await tx.notification.create({ data: {
            userId, type: 'ACCOUNT_REACTIVATED', title: 'Account access restored',
            message: 'Your marketplace account has been reactivated.',
          }});
        }
        return tx.user.findUniqueOrThrow({ where: { id: userId }, select: {
          id: true, email: true, firstName: true, lastName: true, role: true, isActive: true,
        }});
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return { message: nextActive ? 'Customer account reactivated.' : 'Customer account suspended.', user: updated };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('The account is being updated. Refresh and try again.');
      }
      throw error;
    }
  }
}