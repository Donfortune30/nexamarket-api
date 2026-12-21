import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class EmailVerificationService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private digest(code: string) {
    const secret = this.config.get<string>('JWT_SECRET');
    if (!secret || secret.length < 32) throw new ConflictException('Verification service is unavailable.');
    return createHmac('sha256', secret).update(code).digest('hex');
  }

  async request(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, emailVerifiedAt: true, isActive: true, emailVerificationRequestedAt: true } });
    if (!user?.isActive) throw new BadRequestException('Account is unavailable.');
    if (user.emailVerifiedAt) return { message: 'This email address is already verified.', verified: true };
    const now = new Date();
    if (user.emailVerificationRequestedAt && now.getTime() - user.emailVerificationRequestedAt.getTime() < 5 * 60 * 1000) {
      return { message: 'Your request is already in the administrator queue. Please allow the team to contact you.', queued: true };
    }
    await this.prisma.user.update({ where: { id: userId }, data: { emailVerificationRequestedAt: now } });
    return { message: 'Your request has been sent to the NexaMarket administrator. The administrator will send a one-time code to your registered email address.', queued: true };
  }

  async listRequests() {
    const users = await this.prisma.user.findMany({
      where: { emailVerifiedAt: null, emailVerificationRequestedAt: { not: null }, isActive: true },
      orderBy: { emailVerificationRequestedAt: 'asc' },
      take: 100,
      select: { id: true, email: true, firstName: true, lastName: true, emailVerificationRequestedAt: true },
    });
    return { items: users };
  }

  async issueCode(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, emailVerifiedAt: true, emailVerificationRequestedAt: true, isActive: true } });
    if (!user?.isActive || !user.emailVerificationRequestedAt) throw new NotFoundException('No pending email verification request was found.');
    if (user.emailVerifiedAt) throw new ConflictException('This email address is already verified.');
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.deleteMany({ where: { userId, consumedAt: null } }),
      this.prisma.emailVerificationToken.create({ data: { userId, tokenHash: this.digest(code), expiresAt: new Date(now.getTime() + 10 * 60 * 1000), attempts: 0 } }),
    ]);
    return { code, email: user.email, expiresInSeconds: 600, message: 'Send this code to the seller using the marketplace mailbox. It is shown only once.' };
  }

  async confirm(userId: string, code: string) {
    if (!/^\d{6}$/.test(code)) throw new BadRequestException('The verification code is invalid or has expired.');
    const now = new Date();
    const record = await this.prisma.emailVerificationToken.findFirst({
      where: { userId, consumedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, tokenHash: true, attempts: true, expiresAt: true },
    });
    if (!record || record.attempts >= 5) throw new BadRequestException('The verification code is invalid or has expired.');
    const attempt = await this.prisma.emailVerificationToken.updateMany({
      where: { id: record.id, userId, consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } },
      data: { attempts: { increment: 1 } },
    });
    if (attempt.count !== 1) throw new BadRequestException('The verification code is invalid or has expired.');
    const expected = Buffer.from(record.tokenHash, 'hex');
    const supplied = Buffer.from(this.digest(code), 'hex');
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
      throw new BadRequestException('The verification code is invalid or has expired.');
    }
    const consumed = await this.prisma.emailVerificationToken.updateMany({
      where: { id: record.id, userId, consumedAt: null, expiresAt: { gt: now }, attempts: { lte: 5 } },
      data: { consumedAt: now },
    });
    if (consumed.count !== 1) throw new BadRequestException('The verification code is invalid or has expired.');
    await this.prisma.user.updateMany({ where: { id: userId, emailVerifiedAt: null }, data: { emailVerifiedAt: now } });
    await this.prisma.emailVerificationToken.deleteMany({ where: { userId, id: { not: record.id } } });
    return { message: 'Your email address has been verified successfully.' };
  }
}
