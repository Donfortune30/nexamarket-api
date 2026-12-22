import { BadGatewayException, BadRequestException, ConflictException, Injectable } from '@nestjs/common';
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

  private async sendVerificationEmail(to: string, code: string) {
    const from = this.config.get<string>('EMAIL_FROM');
    const configuredFromName = this.config.get<string>('EMAIL_FROM_NAME');
    const senderMatch = from?.match(/^(.*?)<([^<>]+)>$/);
    const fromName = configuredFromName || senderMatch?.[1].trim().replace(/^['\"]|['\"]$/g, '') || 'NexaMarket';
    const fromEmail = senderMatch ? senderMatch[2].trim() : from?.trim();
    const subject = 'Verify your NexaMarket email address';
    const text = 'Your NexaMarket verification code is ' + code + '. It expires in 10 minutes. If you did not request this code, you can ignore this email.';
    const html = '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:28px;color:#172033"><h2>Verify your NexaMarket email</h2><p>Use this one-time code to verify your registered email address:</p><div style="font-size:32px;font-weight:700;letter-spacing:8px;padding:18px;background:#f2f5f9;border-radius:12px;text-align:center">' + code + '</div><p>This code expires in 10 minutes. If you did not request it, ignore this email.</p></div>';
    const mailjetApiKey = this.config.get<string>('MAILJET_API_KEY');
    const mailjetSecretKey = this.config.get<string>('MAILJET_SECRET_KEY');
    const resendApiKey = this.config.get<string>('RESEND_API_KEY');

    if (!from) throw new Error('Email sender is not configured.');

    if (mailjetApiKey && mailjetSecretKey) {
      const response = await fetch('https://api.mailjet.com/v3.1/send', {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(mailjetApiKey + ':' + mailjetSecretKey).toString('base64'),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          Messages: [{
            From: { Email: fromEmail, Name: fromName },
            To: [{ Email: to }],
            Subject: subject,
            TextPart: text,
            HTMLPart: html,
          }],
        }),
      });
      const result = await response.json().catch(() => ({})) as { Messages?: Array<{ Status?: string }> };
      if (!response.ok || result.Messages?.[0]?.Status !== 'success') {
        throw new Error('Mailjet rejected the verification email (HTTP ' + response.status + ').');
      }
      return;
    }

    if (resendApiKey) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + resendApiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
      });
      if (!response.ok) throw new Error('Resend rejected the verification email (HTTP ' + response.status + ').');
      return;
    }

    throw new Error('No email provider credentials are configured.');
  }

  async request(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, emailVerifiedAt: true, isActive: true, emailVerificationRequestedAt: true },
    });
    if (!user?.isActive) throw new BadRequestException('Account is unavailable.');
    if (user.emailVerifiedAt) return { message: 'This email address is already verified.', verified: true };
    const now = new Date();
    if (user.emailVerificationRequestedAt && now.getTime() - user.emailVerificationRequestedAt.getTime() < 60_000) {
      throw new ConflictException('A verification code was sent recently. Check your inbox before requesting another.');
    }
    const hasMailjet = !!this.config.get<string>('MAILJET_API_KEY') && !!this.config.get<string>('MAILJET_SECRET_KEY');
    const hasResend = !!this.config.get<string>('RESEND_API_KEY');
    if (!this.config.get<string>('EMAIL_FROM') || (!hasMailjet && !hasResend)) {
      throw new BadGatewayException('Email delivery is not configured yet. Please contact marketplace support.');
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);
    const token = await this.prisma.emailVerificationToken.create({
      data: { userId, issuedById: null, tokenHash: this.digest(code), expiresAt },
      select: { id: true },
    });
    try {
      await this.sendVerificationEmail(user.email, code);
      await this.prisma.user.updateMany({
        where: { id: userId, emailVerifiedAt: null },
        data: { emailVerificationRequestedAt: now },
      });
    } catch {
      await this.prisma.emailVerificationToken.deleteMany({ where: { id: token.id, consumedAt: null } });
      throw new BadGatewayException('NexaMarket could not send the verification email. Please try again shortly.');
    }
    return { message: 'A verification code has been sent to your registered email address. It expires in 10 minutes.', sent: true, expiresInSeconds: 600 };
  }

  async confirm(userId: string, code: string) {
    if (!/^\d{6}$/.test(code)) throw new BadRequestException('The verification code is invalid or has expired.');
    const now = new Date();
    const record = await this.prisma.emailVerificationToken.findFirst({
      where: { userId, consumedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, tokenHash: true, attempts: true, expiresAt: true },
    });
    if (!record || record.expiresAt <= now || record.attempts >= 5) throw new BadRequestException('The verification code is invalid or has expired.');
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
    return { message: 'Your email address has been verified successfully.' };
  }
}
