import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(), context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException('Authentication required.');

    let payload: { sub?: string; ver?: number; sid?: string; mfa?: boolean };
    try {
      payload = await this.jwt.verifyAsync(token, {
        issuer: 'nexamarket-api',
        audience: 'nexamarket-web',
      });
    } catch {
      throw new UnauthorizedException('Session is invalid or expired.');
    }
    if (typeof payload.sub !== 'string' || !payload.sub || typeof payload.sid !== 'string' || !payload.sid) {
      throw new UnauthorizedException('Session is invalid or expired.');
    }

    // JWT role claims can become stale after an administrator suspends an
    // account or changes its role. Re-check the authoritative account state
    // so revoked access takes effect immediately rather than at token expiry.
    // Keep database failures distinct from invalid credentials: fail closed,
    // but do not silently turn a temporary database outage into a logout.
    const account = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, role: true, isActive: true, authVersion: true },
    });
    if (!account || !account.isActive || (payload.ver ?? 0) !== (account.authVersion ?? 0)) {
      throw new UnauthorizedException('Account is unavailable.');
    }

    const session = await this.prisma.authSession.findFirst({ where: { id: payload.sid, userId: account.id, revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } });
    if (!session) throw new UnauthorizedException('Session is invalid or expired.');
    const verifiedMfa = account.role === 'ADMIN' ? await this.prisma.$queryRaw<Array<{ id: string }>>`SELECT auth_session_id AS id FROM admin_mfa_verified_sessions WHERE auth_session_id = ${session.id} AND user_id = ${account.id} AND expires_at > NOW()` : [];
    const mfaVerified = verifiedMfa.length > 0 && payload.mfa === true;
    if (account.role === 'ADMIN' && !mfaVerified) throw new ForbiddenException('Administrator multi-factor authentication is required. Sign in and complete the verification challenge.');
    request.user = { id: account.id, role: account.role, sid: session.id, ...(account.role === 'ADMIN' ? { mfaVerified } : {}) };
    return true;
  }
}
