import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes } from 'node:crypto';
import { hash } from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private digest(token: string) {
    const secret = this.config.get<string>('JWT_SECRET');
    if (!secret || secret.length < 32) throw new ConflictException('Password recovery is unavailable.');
    return createHmac('sha256', secret).update(token).digest('hex');
  }

  private async sendResetEmail(to: string, token: string) {
    const from = this.config.get<string>('EMAIL_FROM');
    if (!from) throw new Error('Email sender is not configured.');
    const base = (this.config.get<string>('WEB_ORIGIN') || 'https://nexamarket-web.onrender.com').split(',')[0].trim().replace(/\/$/, '');
    const link = base + '/reset-password?token=' + encodeURIComponent(token);
    const subject = 'Reset your NexaMarket password';
    const text = 'We received a request to reset your NexaMarket password. Open this secure link within 30 minutes: ' + link + '. If you did not request this, ignore this email.';
    const html = '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:28px;color:#172033"><h2>Reset your NexaMarket password</h2><p>Use the button below to choose a new password. This link expires in 30 minutes and can only be used once.</p><p><a href="' + link + '" style="display:inline-block;background:#173f76;color:#fff;text-decoration:none;padding:13px 20px;border-radius:8px">Reset password</a></p><p>If the button does not work, copy this link:</p><p style="word-break:break-all">' + link + '</p><p>If you did not request a reset, ignore this email. Your current password will remain unchanged.</p></div>';
    const key = this.config.get<string>('MAILJET_API_KEY');
    const secret = this.config.get<string>('MAILJET_SECRET_KEY');
    const resend = this.config.get<string>('RESEND_API_KEY');
    const senderMatch = from.match(/^(.*?)<([^<>]+)>$/);
    const fromName = this.config.get<string>('EMAIL_FROM_NAME') || senderMatch?.[1].trim().replace(/^['"]|['"]$/g, '') || 'NexaMarket';
    const fromEmail = senderMatch ? senderMatch[2].trim() : from.trim();
    if (key && secret) {
      try {
        const response = await fetch('https://api.mailjet.com/v3.1/send', {
          method: 'POST',
          headers: { Authorization: 'Basic ' + Buffer.from(key + ':' + secret).toString('base64'), 'Content-Type': 'application/json' },
          body: JSON.stringify({ Messages: [{ From: { Email: fromEmail, Name: fromName }, To: [{ Email: to }], Subject: subject, TextPart: text, HTMLPart: html }] }),
        });
        const result = await response.json().catch(() => ({})) as { Messages?: Array<{ Status?: string }> };
        if (response.ok && result.Messages?.[0]?.Status === 'success') return;
      } catch {
        // Continue to the configured secondary provider.
      }
    }
    if (resend) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: 'Bearer ' + resend, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
      });
      if (response.ok) return;
    }
    throw new Error('No configured email provider accepted the password reset email.');
  }

  async request(emailValue: string) {
    const email = emailValue.trim().toLowerCase();
    const generic = { message: 'If an active NexaMarket account exists for that email, a password reset link will be sent shortly.' };
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, email: true, isActive: true } });
    if (!user?.isActive) return generic;
    const recent = await this.prisma.passwordResetToken.findFirst({
      where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 60_000) } }, select: { id: true },
    });
    if (recent) return generic;
    const token = randomBytes(32).toString('base64url');
    const record = await this.prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: this.digest(token), expiresAt: new Date(Date.now() + 30 * 60_000) },
      select: { id: true },
    });
    try {
      await this.sendResetEmail(user.email, token);
    } catch {
      await this.prisma.passwordResetToken.deleteMany({ where: { id: record.id, consumedAt: null } });
      this.logger.warn('Password reset email delivery failed.');
      return generic;
    }
    return generic;
  }

  async requestForCustomer(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, isActive: true },
    });
    if (!user || user.role !== 'CUSTOMER' || !user.isActive) {
      throw new NotFoundException('Active customer account not found.');
    }
    const recent = await this.prisma.passwordResetToken.findFirst({
      where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 60_000) } },
      select: { id: true },
    });
    if (recent) throw new ConflictException('A password reset email was recently requested for this customer.');
    const token = randomBytes(32).toString('base64url');
    const record = await this.prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: this.digest(token), expiresAt: new Date(Date.now() + 30 * 60_000) },
      select: { id: true },
    });
    try {
      await this.sendResetEmail(user.email, token);
    } catch {
      await this.prisma.passwordResetToken.deleteMany({ where: { id: record.id, consumedAt: null } });
      this.logger.warn('Administrator-triggered customer password reset email delivery failed.');
      throw new ServiceUnavailableException('The password reset email could not be sent. Check the email delivery configuration.');
    }
    return { message: 'Password reset email sent to the customer. The secure link expires in 30 minutes.' };
  }

  async confirm(token: string, newPassword: string) {
    if (!/^[A-Za-z0-9_-]{40,128}$/.test(token)) throw new BadRequestException('This password reset link is invalid or expired.');
    const now = new Date();
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: this.digest(token) },
      select: { id: true, userId: true, expiresAt: true, consumedAt: true, attempts: true },
    });
    if (!record || record.consumedAt || record.expiresAt <= now || record.attempts >= 5) {
      throw new BadRequestException('This password reset link is invalid or expired.');
    }
    const attempt = await this.prisma.passwordResetToken.updateMany({
      where: { id: record.id, consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } },
      data: { attempts: { increment: 1 } },
    });
    if (attempt.count !== 1) throw new BadRequestException('This password reset link is invalid or expired.');
    const passwordHash = await hash(newPassword, 12);
    const result = await this.prisma.$transaction(async tx => {
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, consumedAt: null, expiresAt: { gt: now }, attempts: { lte: 5 } },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) throw new BadRequestException('This password reset link is invalid or expired.');
      const updated = await tx.user.updateMany({
        where: { id: record.userId, isActive: true },
        data: { passwordHash, authVersion: { increment: 1 } },
      });
      if (updated.count !== 1) throw new BadRequestException('This password reset link is invalid or expired.');
      await tx.authSession.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: now } });
      await tx.passwordResetToken.updateMany({
        where: { userId: record.userId, id: { not: record.id }, consumedAt: null },
        data: { consumedAt: now },
      });
      return updated.count;
    });
    if (result !== 1) throw new BadRequestException('This password reset link is invalid or expired.');
    return { message: 'Your password has been reset. Sign in using your new password.' };
  }
}
