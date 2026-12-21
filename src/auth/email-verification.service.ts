import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async request(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, firstName: true, emailVerifiedAt: true, isActive: true },
    });
    if (!user || !user.isActive) throw new BadRequestException('Account is unavailable.');
    if (user.emailVerifiedAt) return { message: 'This email address is already verified.' };

    const apiKey = this.config.get<string>('RESEND_API_KEY');
    const from = this.config.get<string>('EMAIL_FROM');
    const webOrigin = this.config.get<string>('WEB_ORIGIN');
    if (!apiKey || !from || !webOrigin) {
      throw new ServiceUnavailableException('Email verification delivery is not configured yet. Please try again later.');
    }

    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.deleteMany({ where: { userId, consumedAt: null } }),
      this.prisma.emailVerificationToken.create({
        data: { userId, tokenHash, expiresAt },
      }),
    ]);

    const verifyUrl = new URL('/verify-email', webOrigin);
    verifyUrl.searchParams.set('token', token);
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [user.email],
        subject: 'Verify your NexaMarket email address',
        html: `<p>Hello ${this.escapeHtml(user.firstName)},</p><p>Confirm your email address to continue seller onboarding.</p><p><a href="${verifyUrl.toString()}">Verify email address</a></p><p>This single-use link expires in 30 minutes. If you did not request it, ignore this message.</p>`,
      }),
    }).catch(() => null);

    if (!response?.ok) {
      await this.prisma.emailVerificationToken.deleteMany({ where: { tokenHash, consumedAt: null } });
      throw new ServiceUnavailableException('The verification email could not be delivered. Please try again later.');
    }
    return { message: 'A verification link has been sent to your email address. It expires in 30 minutes.' };
  }

  async confirm(token: string) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 200) {
      throw new BadRequestException('The verification link is invalid or has expired.');
    }
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, expiresAt: true, consumedAt: true },
    });
    const now = new Date();
    if (!record || record.consumedAt || record.expiresAt <= now) {
      throw new BadRequestException('The verification link is invalid or has expired.');
    }

    await this.prisma.$transaction(async tx => {
      const consumed = await tx.emailVerificationToken.updateMany({
        where: { id: record.id, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        throw new BadRequestException('The verification link is invalid or has expired.');
      }
      await tx.user.updateMany({
        where: { id: record.userId, emailVerifiedAt: null },
        data: { emailVerifiedAt: now },
      });
      await tx.emailVerificationToken.deleteMany({
        where: { userId: record.userId, id: { not: record.id } },
      });
    });
    return { message: 'Your email address has been verified successfully.' };
  }

  private escapeHtml(value: string) {
    return value.replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character] ?? character);
  }
}
