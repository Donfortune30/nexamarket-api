import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuthAuditService } from './auth-audit.service';

const OTP_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

@Injectable()
export class PhoneVerificationService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService, private readonly audit: AuthAuditService) {}

  private digest(code: string) {
    const secret = this.config.get<string>('PHONE_OTP_SECRET') || this.config.get<string>('JWT_SECRET');
    if (!secret) throw new ServiceUnavailableException('Phone verification is not configured.');
    return createHmac('sha256', secret).update(code).digest('hex');
  }

  private async validateNumber(input: string): Promise<string> {
    const phone = input.trim();
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      throw new BadRequestException('Enter a valid international phone number, including its country code (for example, +234...).');
    }
    const accessKey = this.config.get<string>('NUMVERIFY_ACCESS_KEY');
    if (!accessKey) return phone;

    const endpoint = this.config.get<string>('NUMVERIFY_API_URL') || 'https://apilayer.net/api/validate';
    let url: URL;
    try {
      url = new URL(endpoint);
      if (url.protocol !== 'https:') throw new Error('HTTPS is required');
    } catch {
      throw new ServiceUnavailableException('Phone number validation is not configured securely.');
    }
    url.searchParams.set('access_key', accessKey);
    url.searchParams.set('number', phone);
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    } catch {
      throw new ServiceUnavailableException('Phone number validation is temporarily unavailable. Please try again.');
    }
    if (!response.ok) throw new ServiceUnavailableException('Phone number validation is temporarily unavailable.');
    const result = await response.json() as { valid?: boolean; international_format?: string; error?: { info?: string; type?: string; code?: number } };
    if (result.error) throw new ServiceUnavailableException('The phone validation provider returned an error. Please try again later.');
    if (result.valid !== true) throw new BadRequestException('This phone number could not be validated. Check the number and try again.');
    const normalized = (result.international_format || phone).replace(/[^\\d+]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(normalized)) throw new BadRequestException('The phone number format is invalid.');
    return normalized;
  }

  private async sendOtp(phone: string, code: string) {
    const apiKey = this.config.get<string>('TERMII_API_KEY');
    const senderId = this.config.get<string>('TERMII_SENDER_ID');
    if (!apiKey || !senderId) {
      throw new ServiceUnavailableException('SMS delivery is not configured yet. Phone verification cannot be completed.');
    }
    const endpoint = this.config.get<string>('TERMII_SMS_URL') || 'https://api.ng.termii.com/api/sms/send';
    try {
      if (new URL(endpoint).protocol !== 'https:') throw new Error('HTTPS is required');
    } catch {
      throw new ServiceUnavailableException('SMS delivery is not configured securely.');
    }
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: apiKey,
          to: phone.replace(/^\+/, ''),
          from: senderId,
          sms: `Your NexaMarket verification code is ${code}. It expires in 10 minutes. Do not share this code.`,
          type: 'plain',
          channel: 'generic',
        }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new ServiceUnavailableException('SMS delivery is temporarily unavailable. Please try again.');
    }
    if (!response.ok) throw new ServiceUnavailableException('SMS delivery failed. Please try again shortly.');
    const result = await response.json().catch(() => ({})) as { message_id?: string; code?: string | number; message?: string };
    if (!result.message_id && result.code !== 'ok' && result.code !== 200) {
      throw new ServiceUnavailableException('SMS delivery could not be confirmed. Please try again.');
    }
  }

  async status(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { phone: true, phoneVerifiedAt: true },
    });
    if (!user) throw new BadRequestException('Account not found.');
    return { phone: user.phone, verified: Boolean(user.phoneVerifiedAt), verifiedAt: user.phoneVerifiedAt };
  }

  async request(userId: string, input: string) {
    const phone = await this.validateNumber(input);
    const existing = await this.prisma.user.findUnique({ where: { phone }, select: { id: true } });
    if (existing && existing.id !== userId) throw new ConflictException('This phone number is already linked to another account.');

    const now = new Date();
    const recent = await this.prisma.phoneVerificationChallenge.findFirst({
      where: { userId, consumedAt: null, expiresAt: { gt: now }, createdAt: { gt: new Date(now.getTime() - RESEND_COOLDOWN_MS) } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (recent) throw new ConflictException('Please wait before requesting another verification code.');

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.sendOtp(phone, code);
    await this.prisma.phoneVerificationChallenge.create({
      data: {
        userId,
        phone,
        codeHash: this.digest(code),
        expiresAt: new Date(now.getTime() + OTP_TTL_MS),
      },
    });
    await this.audit.record(userId, 'PHONE_VERIFICATION_CODE_SENT', true);
    return { message: 'A verification code has been sent to your phone number.', expiresInSeconds: OTP_TTL_MS / 1000, resendAfterSeconds: RESEND_COOLDOWN_MS / 1000 };
  }

  async confirm(userId: string, code: string) {
    const now = new Date();
    const challenge = await this.prisma.phoneVerificationChallenge.findFirst({
      where: { userId, consumedAt: null, expiresAt: { gt: now }, attempts: { lt: MAX_ATTEMPTS } },
      orderBy: { createdAt: 'desc' },
    });
    if (!challenge) throw new BadRequestException('Your verification code has expired or is unavailable. Request a new code.');

    const supplied = Buffer.from(this.digest(code), 'hex');
    const expected = Buffer.from(challenge.codeHash, 'hex');
    const valid = supplied.length === expected.length && timingSafeEqual(supplied, expected);
    if (!valid) {
      await this.audit.record(userId, 'PHONE_VERIFICATION_FAILED', false);
      const updated = await this.prisma.phoneVerificationChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
        select: { attempts: true },
      });
      if (updated.attempts >= MAX_ATTEMPTS) {
        await this.prisma.phoneVerificationChallenge.update({ where: { id: challenge.id }, data: { consumedAt: now } });
        throw new BadRequestException('Too many incorrect codes. Request a new verification code.');
      }
      throw new BadRequestException('The verification code is incorrect.');
    }

    try {
      await this.prisma.$transaction(async tx => {
        await tx.user.update({ where: { id: userId }, data: { phone: challenge.phone, phoneVerifiedAt: now } });
        await tx.phoneVerificationChallenge.update({ where: { id: challenge.id }, data: { consumedAt: now } });
        await tx.phoneVerificationChallenge.updateMany({
          where: { userId, id: { not: challenge.id }, consumedAt: null },
          data: { consumedAt: now },
        });
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('This phone number is already linked to another account.');
      }
      throw error;
    }
    await this.audit.record(userId, 'PHONE_VERIFICATION_SUCCEEDED', true);
    return { message: 'Your phone number has been verified successfully.', phone: challenge.phone, verified: true, verifiedAt: now };
  }
}
