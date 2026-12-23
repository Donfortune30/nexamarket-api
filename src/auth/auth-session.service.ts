import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class AuthSessionService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService, private readonly config: ConfigService) {}

  private digest(token: string) {
    const secret = this.config.get<string>('JWT_SECRET');
    if (!secret || secret.length < 32) throw new Error('JWT_SECRET must be configured with at least 32 characters.');
    return createHmac('sha256', secret).update(token).digest('hex');
  }

  private async issueAccessToken(userId: string, role: UserRole, authVersion: number, sessionId: string, mfaVerified = false) {
    return this.jwt.signAsync({ sub: userId, role, ver: authVersion, sid: sessionId, mfa: mfaVerified }, {
      secret: this.config.get<string>('JWT_SECRET'),
      expiresIn: '15m', issuer: 'nexamarket-api', audience: 'nexamarket-web',
    });
  }

  async create(userId: string, role: UserRole, authVersion: number, metadata: { userAgent?: string; ipAddress?: string } = {}, mfaVerified = false) {
    const refreshToken = randomBytes(48).toString('base64url');
    const session = await this.prisma.authSession.create({ data: {
      userId, familyId: randomUUID(), tokenHash: this.digest(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      userAgent: metadata.userAgent?.slice(0, 300), ipAddress: metadata.ipAddress?.slice(0, 64),
    }, select: { id: true, expiresAt: true } });
    if (mfaVerified && role === UserRole.ADMIN) {
      await this.prisma.$executeRaw`INSERT INTO admin_mfa_verified_sessions (auth_session_id, user_id, expires_at) VALUES (${session.id}, ${userId}, ${session.expiresAt}) ON CONFLICT (auth_session_id) DO NOTHING`;
    }
    return { accessToken: await this.issueAccessToken(userId, role, authVersion, session.id, mfaVerified), refreshToken };
  }

  async refresh(refreshToken: string, metadata: { userAgent?: string; ipAddress?: string } = {}) {
    if (!/^[A-Za-z0-9_-]{60,100}$/.test(refreshToken)) throw new UnauthorizedException('Session is invalid or expired.');
    const current = await this.prisma.authSession.findUnique({ where: { tokenHash: this.digest(refreshToken) }, include: { user: { select: { id: true, role: true, authVersion: true, isActive: true } } } });
    if (!current) throw new UnauthorizedException('Session is invalid or expired.');
    if (current.revokedAt) {
      await this.prisma.authSession.updateMany({ where: { familyId: current.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException('Session reuse detected. Please sign in again.');
    }
    if (current.expiresAt <= new Date() || !current.user.isActive) throw new UnauthorizedException('Session is invalid or expired.');
    const nextToken = randomBytes(48).toString('base64url');
    const verifiedMfa = current.user.role === UserRole.ADMIN ? await this.prisma.$queryRaw<Array<{ id: string }>>`SELECT auth_session_id AS id FROM admin_mfa_verified_sessions WHERE auth_session_id = ${current.id} AND user_id = ${current.userId} AND expires_at > NOW()` : [];
    const mfaVerified = verifiedMfa.length > 0;
    const next = await this.prisma.$transaction(async tx => {
      const changed = await tx.authSession.updateMany({ where: { id: current.id, revokedAt: null, expiresAt: { gt: new Date() } }, data: { revokedAt: new Date(), lastUsedAt: new Date() } });
      if (changed.count !== 1) throw new UnauthorizedException('Session is invalid or expired.');
      const created = await tx.authSession.create({ data: {
        userId: current.userId, familyId: current.familyId, tokenHash: this.digest(nextToken),
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        userAgent: metadata.userAgent?.slice(0, 300), ipAddress: metadata.ipAddress?.slice(0, 64),
      }, select: { id: true, expiresAt: true } });
      await tx.authSession.update({ where: { id: current.id }, data: { replacedById: created.id } });
      return created;
    });
    if (mfaVerified) {
      await this.prisma.$executeRaw`INSERT INTO admin_mfa_verified_sessions (auth_session_id, user_id, expires_at) VALUES (${next.id}, ${current.userId}, ${next.expiresAt}) ON CONFLICT (auth_session_id) DO NOTHING`;
    }
    return { accessToken: await this.issueAccessToken(current.user.id, current.user.role, current.user.authVersion, next.id, mfaVerified), refreshToken: nextToken };
  }

  async revoke(sessionId: string, userId: string) {
    await this.prisma.authSession.updateMany({ where: { id: sessionId, userId, revokedAt: null }, data: { revokedAt: new Date() } });
    return { message: 'Session signed out.' };
  }

  async revokeAll(userId: string, exceptSessionId?: string) {
    await this.prisma.authSession.updateMany({ where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) }, data: { revokedAt: new Date() } });
    return { message: 'Other sessions have been signed out.' };
  }

  async list(userId: string) {
    return this.prisma.authSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, lastUsedAt: true, expiresAt: true },
    });
  }
}