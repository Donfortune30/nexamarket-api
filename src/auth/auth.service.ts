import { ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { MarketplaceAgreementType, Prisma, UserRole } from '@prisma/client';
import { timingSafeEqual, randomBytes } from 'node:crypto';
import { AuthSessionService } from './auth-session.service';
import { AuthAuditService } from './auth-audit.service';
import { AdminMfaService } from './admin-mfa.service';
import { MailboxlayerService } from './mailboxlayer.service';
import { compare, hash } from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly sessions: AuthSessionService,
    private readonly audit: AuthAuditService,
    private readonly adminMfa: AdminMfaService,
    private readonly mailboxlayer: MailboxlayerService,
  ) {}

  async register(dto: RegisterDto) {
    if (dto.acceptTerms !== true || dto.acceptPrivacy !== true) {
      throw new ForbiddenException('You must accept the Terms of Service and Privacy Policy to create an account.');
    }
    const email = dto.email.trim().toLowerCase();
    await this.mailboxlayer.validateForRegistration(email);
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new ConflictException('An account with this email already exists.');

    let referrerId: string | undefined;
    if (dto.referralCode?.trim()) {
      const referrer = await this.prisma.user.findUnique({
        where: { referralCode: dto.referralCode.trim().toUpperCase() },
        select: { id: true, role: true, isActive: true },
      });
      if (!referrer || !referrer.isActive || referrer.role !== UserRole.CUSTOMER) {
        throw new ConflictException('That referral code is invalid or unavailable.');
      }
      referrerId = referrer.id;
    }
    const passwordHash = await hash(dto.password, 12);
    const referralCode = randomBytes(8).toString('hex').slice(0, 10).toUpperCase();
    const user = await this.prisma.user.create({
      data: {
        email, passwordHash, referralCode, ...(referrerId ? { referredById: referrerId } : {}),
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        role: UserRole.CUSTOMER,
        termsAcceptedAt: new Date(),
        termsVersion: 'v1',
        privacyAcceptedAt: new Date(),
        privacyVersion: 'v1',
        agreementAcceptances: { create: [
          { agreementType: MarketplaceAgreementType.CUSTOMER_TERMS, version: 'v1' },
          { agreementType: MarketplaceAgreementType.PRIVACY_POLICY, version: 'v1' },
        ] },
      },
      select: { id: true, email: true, firstName: true, lastName: true, role: true, createdAt: true },
    });
    return { user, ...await this.sessions.create(user.id, user.role, 0) };
  }

  async login(dto: LoginDto, metadata: { userAgent?: string; ipAddress?: string } = {}) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !user.isActive || !(await compare(dto.password, user.passwordHash))) {
      await this.audit.record(user?.id ?? null, 'LOGIN_FAILED', false);
      throw new UnauthorizedException('Email or password is incorrect.');
    }
    const safeUser = {
      id: user.id, email: user.email, firstName: user.firstName,
      lastName: user.lastName, role: user.role,
    };
    if (user.role === UserRole.ADMIN) {
      await this.audit.record(user.id, 'ADMIN_PASSWORD_VERIFIED', true);
      return { user: safeUser, ...await this.adminMfa.beginLogin(user.id, user.email) };
    }
    await this.audit.record(user.id, 'LOGIN_SUCCEEDED', true);
    return { user: safeUser, ...await this.sessions.create(user.id, user.role, user.authVersion, metadata) };
  }

  async bootstrapFirstAdmin(userId: string, suppliedSecret: string | undefined) {
    const expectedSecret = this.config.get<string>('ADMIN_BOOTSTRAP_SECRET');
    if (!expectedSecret || expectedSecret.length < 32) {
      throw new ForbiddenException('First administrator setup is not enabled.');
    }
    if (!suppliedSecret) throw new UnauthorizedException('Administrator setup code is required.');
    const expected = Buffer.from(expectedSecret, 'utf8');
    const supplied = Buffer.from(suppliedSecret, 'utf8');
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
      throw new UnauthorizedException('Administrator setup code is invalid.');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existingAdmins = await tx.user.count({ where: { role: UserRole.ADMIN } });
        if (existingAdmins > 0) {
          throw new ConflictException('The first administrator has already been configured.');
        }
        const promoted = await tx.user.updateMany({
          where: { id: userId, role: UserRole.CUSTOMER, isActive: true },
          data: { role: UserRole.ADMIN },
        });
        if (promoted.count !== 1) {
          throw new ForbiddenException('Only an active customer account can complete first administrator setup.');
        }
        return tx.user.findUniqueOrThrow({
          where: { id: userId },
          select: { id: true, email: true, firstName: true, lastName: true, role: true },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Administrator setup is already being completed. Please sign in and try again.');
      }
      throw error;
    }
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, firstName: true, lastName: true, phone: true, role: true, isActive: true, emailVerifiedAt: true, avatarUrl: true, preferredLanguage: true, preferredCurrency: true },
    });
    if (!user || !user.isActive) throw new UnauthorizedException('Account is unavailable.');
    return user;
  }

  async updatePreferences(userId: string, preferences: { language?: string; currency?: string }) {
    const data: { preferredLanguage?: string; preferredCurrency?: string } = {};
    if (preferences.language !== undefined) data.preferredLanguage = preferences.language;
    if (preferences.currency !== undefined) data.preferredCurrency = preferences.currency;
    if (Object.keys(data).length === 0) {
      return this.getProfile(userId);
    }
    const user = await this.prisma.user.update({
      where: { id: userId },
      data,
      select: {
        id: true, email: true, preferredLanguage: true, preferredCurrency: true,
      },
    });
    return user;
  }

  async changeOwnPassword(userId: string, dto: { currentPassword: string; newPassword: string }) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive || (user.role !== UserRole.CUSTOMER && user.role !== UserRole.VENDOR)) {
      throw new ForbiddenException('Customer account access is required.');
    }
    if (!(await compare(dto.currentPassword, user.passwordHash))) {
      throw new UnauthorizedException('Current password is incorrect.');
    }
    if (dto.currentPassword === dto.newPassword) {
      throw new ConflictException('Choose a new password different from your current password.');
    }
    const passwordHash = await hash(dto.newPassword, 12);
    await this.prisma.$transaction(async tx => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash, authVersion: { increment: 1 } } });
      await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    await this.audit.record(userId, 'PASSWORD_CHANGED', true);
    return { message: 'Your password has been updated. Please sign in again.' };
  }

  async updateAdminProfile(userId: string, dto: { firstName: string; lastName: string }) {
    const current = await this.prisma.user.findUnique({ where: { id: userId }, select: { role: true, isActive: true } });
    if (!current || current.role !== UserRole.ADMIN || !current.isActive) {
      throw new ForbiddenException('Administrator access is required.');
    }
    return this.prisma.user.update({
      where: { id: userId },
      data: { firstName: dto.firstName.trim(), lastName: dto.lastName.trim() },
      select: { id: true, email: true, firstName: true, lastName: true, role: true },
    });
  }

  async changeAdminPassword(userId: string, dto: { currentPassword: string; newPassword: string }) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.role !== UserRole.ADMIN || !user.isActive) {
      throw new ForbiddenException('Administrator access is required.');
    }
    if (!(await compare(dto.currentPassword, user.passwordHash))) {
      throw new UnauthorizedException('Current password is incorrect.');
    }
    if (dto.currentPassword === dto.newPassword) {
      throw new ConflictException('Choose a new password different from your current password.');
    }
    const passwordHash = await hash(dto.newPassword, 12);
    await this.prisma.$transaction(async tx => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash, authVersion: { increment: 1 } } });
      await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    await this.audit.record(userId, 'PASSWORD_CHANGED', true);
    return { message: 'Administrator password updated successfully.' };
  }

}
