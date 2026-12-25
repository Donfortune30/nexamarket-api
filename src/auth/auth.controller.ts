import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards, Headers, Patch, Param } from '@nestjs/common';
import { AuthService } from './auth.service';
import { Throttle } from '@nestjs/throttler';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { Public } from './decorators/public.decorator';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';
import { Roles } from './decorators/roles.decorator';
import { UserRole } from '@prisma/client';
import { UpdateAdminProfileDto } from './dto/update-admin-profile.dto';
import { ChangeAdminPasswordDto } from './dto/change-admin-password.dto';
import { EmailVerificationService } from './email-verification.service';
import { ConfirmEmailVerificationDto } from './dto/confirm-email-verification.dto';
import { PasswordResetService } from './password-reset.service';
import { RequestPasswordResetDto } from './dto/request-password-reset.dto';
import { ConfirmPasswordResetDto } from './dto/confirm-password-reset.dto';
import { AuthSessionService } from './auth-session.service';
import { AdminMfaService } from './admin-mfa.service';
import { PhoneVerificationService } from './phone-verification.service';
import { RequestPhoneVerificationDto } from './dto/request-phone-verification.dto';
import { ConfirmPhoneVerificationDto } from './dto/confirm-phone-verification.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly emailVerification: EmailVerificationService, private readonly passwordReset: PasswordResetService, private readonly sessions: AuthSessionService, private readonly adminMfa: AdminMfaService, private readonly phoneVerification: PhoneVerificationService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  register(@Body() dto: RegisterDto) { return this.auth.register(dto); }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto, @Req() req: any) { return this.auth.login(dto, { userAgent: req.headers['user-agent'], ipAddress: req.ip }); }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('admin-mfa/enrollment/start')
  @HttpCode(HttpStatus.OK)
  startAdminMfaEnrollment(@Body('challengeToken') token: string) { return this.adminMfa.startEnrollment(token); }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('admin-mfa/enrollment/confirm')
  @HttpCode(HttpStatus.OK)
  confirmAdminMfaEnrollment(@Body() body: { challengeToken: string; code: string }, @Req() req: any) {
    return this.adminMfa.confirmEnrollment(body.challengeToken, body.code, { userAgent: req.headers['user-agent'], ipAddress: req.ip });
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('admin-mfa/verify')
  @HttpCode(HttpStatus.OK)
  verifyAdminMfa(@Body() body: { challengeToken: string; code: string }, @Req() req: any) {
    return this.adminMfa.verifyLogin(body.challengeToken, body.code, { userAgent: req.headers['user-agent'], ipAddress: req.ip });
  }

  @Get('admin-mfa/status')
  @UseGuards(JwtAuthGuard)
  @Roles(UserRole.ADMIN)
  adminMfaStatus(@Req() req: { user: { id: string } }) { return this.adminMfa.status(req.user.id); }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body('refreshToken') refreshToken: string, @Req() req: any) {
    return this.sessions.refresh(refreshToken, { userAgent: req.headers['user-agent'], ipAddress: req.ip });
  }

  @Get('sessions')
  listSessions(@Req() req: { user: { id: string } }) {
    return this.sessions.list(req.user.id);
  }

  @Post('sessions/revoke-others')
  revokeOtherSessions(@Req() req: { user: { id: string; sid: string } }) {
    return this.sessions.revokeAll(req.user.id, req.user.sid);
  }

  @Post('logout')
  logout(@Req() req: { user: { id: string; sid: string } }) {
    return this.sessions.revoke(req.user.sid, req.user.id);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('password-reset/request')
  requestPasswordReset(@Body() dto: RequestPasswordResetDto) {
    return this.passwordReset.request(dto.email);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password-reset/confirm')
  @HttpCode(HttpStatus.OK)
  confirmPasswordReset(@Body() dto: ConfirmPasswordResetDto) {
    return this.passwordReset.confirm(dto.token, dto.password);
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('bootstrap-admin')
  bootstrapAdmin(
    @Req() req: { user: { id: string } },
    @Headers('x-admin-bootstrap-secret') secret?: string,
  ) {
    return this.auth.bootstrapFirstAdmin(req.user.id, secret);
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('email-verification/request')
  requestEmailVerification(@Req() req: { user: { id: string } }) {
    return this.emailVerification.request(req.user.id);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('email-verification/confirm')
  @HttpCode(HttpStatus.OK)
  confirmEmailVerification(@Req() req: { user: { id: string } }, @Body() dto: ConfirmEmailVerificationDto) {
    return this.emailVerification.confirm(req.user.id, dto.token);
  }

  @Patch('preferences')
  @UseGuards(JwtAuthGuard)
  updatePreferences(@Req() req: { user: { id: string } }, @Body() dto: UpdatePreferencesDto) {
    return this.auth.updatePreferences(req.user.id, dto);
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('admin/customers/:id/password-reset')
  @Roles(UserRole.ADMIN)
  requestCustomerPasswordReset(@Param('id') id: string) {
    return this.passwordReset.requestForCustomer(id);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Patch('password')
  changeOwnPassword(@Req() req: { user: { id: string } }, @Body() dto: ChangeAdminPasswordDto) {
    return this.auth.changeOwnPassword(req.user.id, dto);
  }

  @Patch('admin/profile')
  @UseGuards(JwtAuthGuard)
  @Roles(UserRole.ADMIN)
  updateAdminProfile(@Req() req: { user: { id: string } }, @Body() dto: UpdateAdminProfileDto) {
    return this.auth.updateAdminProfile(req.user.id, dto);
  }

  @Patch('admin/password')
  @UseGuards(JwtAuthGuard)
  @Roles(UserRole.ADMIN)
  changeAdminPassword(@Req() req: { user: { id: string } }, @Body() dto: ChangeAdminPasswordDto) {
    return this.auth.changeAdminPassword(req.user.id, dto);
  }

  @Get('phone-verification/status')
  phoneVerificationStatus(@Req() req: { user: { id: string } }) {
    return this.phoneVerification.status(req.user.id);
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('phone-verification/request')
  requestPhoneVerification(@Req() req: { user: { id: string } }, @Body() dto: RequestPhoneVerificationDto) {
    return this.phoneVerification.request(req.user.id, dto.phone);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('phone-verification/confirm')
  @HttpCode(HttpStatus.OK)
  confirmPhoneVerification(@Req() req: { user: { id: string } }, @Body() dto: ConfirmPhoneVerificationDto) {
    return this.phoneVerification.confirm(req.user.id, dto.code);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Req() req: { user: { id: string } }) { return this.auth.getProfile(req.user.id); }
}
