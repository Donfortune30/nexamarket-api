import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { PayoutsService } from './payouts.service';
import { VerifyPayoutAccountDto } from './dto/verify-payout-account.dto';
import { RequestPayoutDto } from './dto/request-payout.dto';
import { ReviewPayoutDto } from './dto/review-payout.dto';
import { MarkPayoutPaidDto } from './dto/mark-payout-paid.dto';
import { FinalizePayoutTransferDto } from './dto/finalize-payout-transfer.dto';

type AuthRequest = { user: { id: string } };

@Controller('vendors')
export class PayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Get('payout-account/banks')
  @Roles(UserRole.VENDOR)
  listBanks(@Req() req: AuthRequest) {
    return this.payouts.listBanks(req.user.id);
  }

  @Post('payout-account/verify')
  @Roles(UserRole.VENDOR)
  verifyAccount(@Req() req: AuthRequest, @Body() dto: VerifyPayoutAccountDto) {
    return this.payouts.verifyPayoutAccount(req.user.id, dto);
  }

  @Get('payouts/summary')
  @Roles(UserRole.VENDOR)
  summary(@Req() req: AuthRequest) {
    return this.payouts.getSummary(req.user.id);
  }

  @Get('payouts/eligibility')
  @Roles(UserRole.VENDOR)
  eligibility(@Req() req: AuthRequest) {
    return this.payouts.getEligibility(req.user.id);
  }

  @Get('admin/payouts/eligibility')
  @Roles(UserRole.ADMIN)
  adminEligibility() {
    return this.payouts.getAdminEligibility();
  }

  @Get('payouts')
  @Roles(UserRole.VENDOR)
  listMine(@Req() req: AuthRequest) {
    return this.payouts.listMyRequests(req.user.id);
  }

  @Post('payouts')
  @Roles(UserRole.VENDOR)
  requestPayout(@Req() req: AuthRequest, @Body() dto: RequestPayoutDto) {
    return this.payouts.requestPayout(req.user.id, dto);
  }

  @Get('admin/payouts')
  @Roles(UserRole.ADMIN)
  listForAdmin(@Query('status') status?: string) {
    return this.payouts.listForAdmin(status);
  }

  @Patch('admin/payouts/:id/approve')
  @Roles(UserRole.ADMIN)
  approve(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.payouts.approve(req.user.id, id);
  }

  @Patch('admin/payouts/:id/reject')
  @Roles(UserRole.ADMIN)
  reject(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ReviewPayoutDto) {
    return this.payouts.reject(req.user.id, id, dto);
  }

  @Patch('admin/payouts/:id/cancel')
  @Roles(UserRole.ADMIN)
  cancel(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ReviewPayoutDto) {
    return this.payouts.cancel(req.user.id, id, dto);
  }

  @Post('admin/payouts/:id/paystack-transfer')
  @Roles(UserRole.ADMIN)
  initiatePaystackTransfer(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.payouts.initiatePaystackTransfer(req.user.id, id);
  }

  @Post('admin/payouts/:id/paystack-transfer/finalize')
  @Roles(UserRole.ADMIN)
  finalizePaystackTransfer(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: FinalizePayoutTransferDto) {
    return this.payouts.finalizePaystackTransfer(req.user.id, id, dto.otp);
  }

  @Post('admin/payouts/:id/paystack-transfer/verify')
  @Roles(UserRole.ADMIN)
  verifyPaystackTransfer(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.payouts.verifyPaystackTransfer(id);
  }

  @Patch('admin/payouts/:id/paid')
  @Roles(UserRole.ADMIN)
  markPaid(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: MarkPayoutPaidDto) {
    return this.payouts.markPaid(req.user.id, id, dto);
  }
}
