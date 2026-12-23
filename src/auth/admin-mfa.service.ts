import { Injectable, UnauthorizedException, ConflictException, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { compare, hash } from 'bcryptjs';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthSessionService } from './auth-session.service';
import { AuthAuditService } from './auth-audit.service';

type Metadata = { userAgent?: string; ipAddress?: string };
type Challenge = { sub: string; purpose: 'admin-mfa-enrollment' | 'admin-mfa-login' };

@Injectable()
export class AdminMfaService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService, private readonly jwt: JwtService, private readonly sessions: AuthSessionService, private readonly audit: AuthAuditService) {}

  private encryptionKey(): Buffer {
    const configured = this.config.get<string>('ADMIN_MFA_ENCRYPTION_KEY') || '';
    let key: Buffer;
    try { key = /^[a-f0-9]{64}$/i.test(configured) ? Buffer.from(configured, 'hex') : Buffer.from(configured, 'base64'); }
    catch { key = Buffer.alloc(0); }
    if (key.length !== 32) throw new InternalServerErrorException('Administrator MFA encryption is not configured. Set ADMIN_MFA_ENCRYPTION_KEY to a random 32-byte key encoded as 64 hex characters or base64.');
    return key;
  }

  private encrypt(value: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
  }

  private decrypt(value: string): string {
    try {
      const [iv, tag, data] = value.split('.');
      const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey(), Buffer.from(iv, 'base64url'));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
    } catch { throw new InternalServerErrorException('Administrator MFA data could not be decrypted.'); }
  }

  private async challenge(userId: string, purpose: Challenge['purpose']): Promise<string> {
    return this.jwt.signAsync({ sub: userId, purpose }, { expiresIn: '5m', issuer: 'nexamarket-api', audience: 'nexamarket-admin-mfa' });
  }

  private async readChallenge(token: string, purpose: Challenge['purpose']): Promise<string> {
    try {
      const claims = await this.jwt.verifyAsync<Challenge>(token, { issuer: 'nexamarket-api', audience: 'nexamarket-admin-mfa' });
      if (!claims.sub || claims.purpose !== purpose) throw new Error('invalid');
      const user = await this.prisma.user.findUnique({ where: { id: claims.sub }, select: { id: true, role: true, isActive: true } });
      if (!user || user.role !== UserRole.ADMIN || !user.isActive) throw new Error('invalid');
      return user.id;
    } catch { throw new UnauthorizedException('Administrator verification challenge is invalid or expired. Sign in again.'); }
  }

  private totp(secret: string, counter: number): string {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0, value = 0; const key: number[] = [];
    for (const char of secret) { value = (value << 5) | alphabet.indexOf(char); bits += 5; if (bits >= 8) { key.push((value >>> (bits - 8)) & 255); bits -= 8; } }
    const digest = createHmac('sha1', Buffer.from(key)).update(Buffer.from([
      Math.floor(counter / 0x100000000), counter >>> 0,
    ].map(n => n >>> 0).flatMap(n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]))).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const binary = ((digest[offset] & 0x7f) << 24) | ((digest[offset + 1] & 0xff) << 16) | ((digest[offset + 2] & 0xff) << 8) | (digest[offset + 3] & 0xff);
    return String(binary % 1_000_000).padStart(6, '0');
  }

  private base32(bytes: Buffer): string {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0, value = 0, output = '';
    for (const byte of bytes) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { output += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; } }
    if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
    return output;
  }

  private verifyCode(secret: string, code: string): boolean {
    if (!/^\d{6}$/.test(code)) return false;
    const step = Math.floor(Date.now() / 30_000);
    for (const drift of [-1, 0, 1]) {
      const expected = Buffer.from(this.totp(secret, step + drift));
      const supplied = Buffer.from(code);
      if (expected.length === supplied.length && timingSafeEqual(expected, supplied)) return true;
    }
    return false;
  }

  async beginLogin(userId: string, email: string) {
    const rows = await this.prisma.$queryRaw<Array<{ enabled_at: Date | null }>>`SELECT enabled_at FROM admin_mfa_factors WHERE user_id = ${userId}`;
    const enrollmentRequired = !rows[0]?.enabled_at;
    return { mfaRequired: true, enrollmentRequired, challengeToken: await this.challenge(userId, enrollmentRequired ? 'admin-mfa-enrollment' : 'admin-mfa-login') };
  }

  async startEnrollment(token: string) {
    const userId = await this.readChallenge(token, 'admin-mfa-enrollment');
    const existing = await this.prisma.$queryRaw<Array<{ enabled_at: Date | null }>>`SELECT enabled_at FROM admin_mfa_factors WHERE user_id = ${userId}`;
    if (existing[0]?.enabled_at) throw new ConflictException('Administrator MFA is already enabled.');
    const secret = this.base32(randomBytes(20));
    const pendingExpires = new Date(Date.now() + 10 * 60_000);
    await this.prisma.$executeRaw`INSERT INTO admin_mfa_factors (user_id, pending_secret_enc, pending_expires_at, updated_at) VALUES (${userId}, ${this.encrypt(secret)}, ${pendingExpires}, NOW()) ON CONFLICT (user_id) DO UPDATE SET pending_secret_enc = EXCLUDED.pending_secret_enc, pending_expires_at = EXCLUDED.pending_expires_at, updated_at = NOW() WHERE admin_mfa_factors.enabled_at IS NULL`;
    const account = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    const label = encodeURIComponent('NexaMarket:' + account.email);
    return { secret, manualEntryKey: secret, otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=NexaMarket&algorithm=SHA1&digits=6&period=30`, expiresAt: pendingExpires.toISOString() };
  }

  async confirmEnrollment(token: string, code: string, metadata: Metadata) {
    const userId = await this.readChallenge(token, 'admin-mfa-enrollment');
    const pending = await this.prisma.$queryRaw<Array<{ pending_secret_enc: string; pending_expires_at: Date }>>`SELECT pending_secret_enc, pending_expires_at FROM admin_mfa_factors WHERE user_id = ${userId} AND enabled_at IS NULL AND pending_secret_enc IS NOT NULL AND pending_expires_at > NOW()`;
    if (!pending[0] || !this.verifyCode(this.decrypt(pending[0].pending_secret_enc), code)) {
      await this.audit.record(userId, 'ADMIN_MFA_ENROLLMENT_FAILED', false);
      throw new UnauthorizedException('The authenticator code is invalid or the enrollment expired.');
    }
    const secretEnc = pending[0].pending_secret_enc;
    const codes = Array.from({ length: 10 }, () => randomBytes(6).toString('hex').toUpperCase());
    // Perform deliberately expensive password hashing before opening the database
    // transaction. Ten bcrypt hashes can exceed Prisma's default 5s interactive
    // transaction timeout on production instances.
    const recoveryRows = await Promise.all(codes.map(async code => ({
      id: randomUUID(),
      codeHash: await hash(code, 10),
    })));
    await this.prisma.$transaction(async tx => {
      const changed = await tx.$executeRaw`UPDATE admin_mfa_factors SET secret_enc = ${secretEnc}, pending_secret_enc = NULL, pending_expires_at = NULL, enabled_at = NOW(), updated_at = NOW() WHERE user_id = ${userId} AND enabled_at IS NULL AND pending_expires_at > NOW()`;
      if (changed !== 1) throw new ConflictException('MFA enrollment has already been completed or expired.');
      await tx.$executeRaw`INSERT INTO admin_mfa_recovery_codes (id, user_id, code_hash) VALUES ${this.prisma.join(recoveryRows.map(row => this.prisma.sql`(${row.id}, ${userId}, ${row.codeHash})`))}`;
    });
    await this.audit.record(userId, 'ADMIN_MFA_ENABLED', true);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, email: true, firstName: true, lastName: true, role: true, authVersion: true } });
    const session = await this.sessions.create(user.id, user.role, user.authVersion, metadata, true);
    return { user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role }, ...session, recoveryCodes: codes };
  }

  async verifyLogin(token: string, code: string, metadata: Metadata) {
    const userId = await this.readChallenge(token, 'admin-mfa-login');
    const factors = await this.prisma.$queryRaw<Array<{ secret_enc: string }>>`SELECT secret_enc FROM admin_mfa_factors WHERE user_id = ${userId} AND enabled_at IS NOT NULL`;
    if (!factors[0]?.secret_enc) throw new UnauthorizedException('Administrator MFA is not enabled. Sign in again.');
    const secret = this.decrypt(factors[0].secret_enc);
    let valid = this.verifyCode(secret, code);
    if (!valid && /^[A-F0-9]{12}$/.test(code)) {
      const unused = await this.prisma.$queryRaw<Array<{ id: string; code_hash: string }>>`SELECT id, code_hash FROM admin_mfa_recovery_codes WHERE user_id = ${userId} AND used_at IS NULL ORDER BY created_at ASC`;
      for (const recovery of unused) {
        if (await compare(code, recovery.code_hash)) {
          const consumed = await this.prisma.$executeRaw`UPDATE admin_mfa_recovery_codes SET used_at = NOW() WHERE id = ${recovery.id} AND used_at IS NULL`;
          valid = consumed === 1;
          break;
        }
      }
    }
    if (!valid) {
      await this.audit.record(userId, 'ADMIN_MFA_VERIFICATION_FAILED', false);
      throw new UnauthorizedException('Authenticator code or unused recovery code is incorrect.');
    }
    await this.audit.record(userId, 'ADMIN_MFA_VERIFIED', true);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, email: true, firstName: true, lastName: true, role: true, authVersion: true } });
    return { user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role }, ...await this.sessions.create(user.id, user.role, user.authVersion, metadata, true) };
  }

  async status(userId: string) {
    const rows = await this.prisma.$queryRaw<Array<{ enabled_at: Date | null }>>`SELECT enabled_at FROM admin_mfa_factors WHERE user_id = ${userId}`;
    const remaining = await this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM admin_mfa_recovery_codes WHERE user_id = ${userId} AND used_at IS NULL`;
    return { enabled: !!rows[0]?.enabled_at, recoveryCodesRemaining: Number(remaining[0]?.count ?? 0) };
  }
}
