import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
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
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new ConflictException('An account with this email already exists.');

    const passwordHash = await hash(dto.password, 12);
    const user = await this.prisma.user.create({
      data: {
        email, passwordHash,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        role: UserRole.CUSTOMER,
      },
      select: { id: true, email: true, firstName: true, lastName: true, role: true, createdAt: true },
    });
    return { user, accessToken: await this.issueToken(user.id, user.role) };
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !user.isActive || !(await compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Email or password is incorrect.');
    }
    const safeUser = {
      id: user.id, email: user.email, firstName: user.firstName,
      lastName: user.lastName, role: user.role,
    };
    return { user: safeUser, accessToken: await this.issueToken(user.id, user.role) };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, firstName: true, lastName: true, role: true, isActive: true, emailVerifiedAt: true },
    });
    if (!user || !user.isActive) throw new UnauthorizedException('Account is unavailable.');
    return user;
  }

  private issueToken(userId: string, role: UserRole) {
    const secret = this.config.get<string>('JWT_SECRET');
    if (!secret || secret.length < 32) {
      throw new Error('JWT_SECRET must be configured with at least 32 characters.');
    }
    return this.jwt.signAsync(
      { sub: userId, role },
      { secret, expiresIn: '15m', issuer: 'nexamarket-api', audience: 'nexamarket-web' },
    );
  }
}
