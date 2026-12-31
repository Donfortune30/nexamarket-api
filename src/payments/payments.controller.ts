import { Controller, Post, Param, Req, Body, Headers, HttpCode, Get, Patch, Optional } from '@nestjs/common';
import { UserRole, RefundStatus } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { PaymentsService } from './payments.service';
import { PayoutsService } from '../payouts/payouts.service';

type RequestWithUser = { user: { id: string }; rawBody?: Buffer };

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService, @Optional() private readonly payouts?: PayoutsService) {}

  @Public()
  @Get('international-card-support')
  internationalCardSupport() {
    return this.payments.internationalCardReadiness();
  }

  @Get('admin/gateway-eligibility')
  @Roles(UserRole.ADMIN)
  gatewayEligibility() {
    return this.payments.gatewayEligibility();
  }

  @Get('admin/international-card-readiness')
  @Roles(UserRole.ADMIN)
  internationalCardReadinessForAdmin() {
    return this.payments.internationalCardReadiness();
  }

  @Get('pay-with-bank/banks')
  @Roles(UserRole.CUSTOMER)
  listPayWithBankBanks() {
    return this.payments.listPayWithBankBanks();
  }

  @Post('orders/:orderId/initialize')
  @Roles(UserRole.CUSTOMER)
  initialize(@Req() req: RequestWithUser, @Param('orderId') orderId: string, @Body() body: { method?: string; bankCode?: string; accountNumber?: string; phone?: string; token?: string }) {
    return this.payments.initialize(req.user.id, orderId, body?.method ?? 'card', body);
  }

  @Post('orders/:orderId/pay-with-bank/action')
  @Roles(UserRole.CUSTOMER)
  submitPayWithBankAction(@Req() req: RequestWithUser, @Param('orderId') orderId: string, @Body() body: { action?: string; value?: string; address?: string; city?: string; state?: string; zipCode?: string }) {
    return this.payments.submitPayWithBankAction(req.user.id, orderId, body);
  }

  @Post('orders/:orderId/pay-with-bank/otp')
  @Roles(UserRole.CUSTOMER)
  submitPayWithBankOtp(@Req() req: RequestWithUser, @Param('orderId') orderId: string, @Body() body: { otp?: string }) {
    return this.payments.submitPayWithBankOtp(req.user.id, orderId, body?.otp ?? '');
  }

  @Post('orders/:orderId/bank-transfer-reference')
  @Roles(UserRole.CUSTOMER)
  submitTransferReference(@Req() req: RequestWithUser, @Param('orderId') orderId: string, @Body() body: { reference?: string }) {
    return this.payments.submitTransferReference(req.user.id, orderId, body.reference ?? '');
  }

  @Post('orders/:orderId/refund-request')
  @Roles(UserRole.CUSTOMER)
  requestCustomerRefund(@Req() req: RequestWithUser, @Param('orderId') orderId: string, @Body() body: { reason?: string }) {
    return this.payments.requestRefundForCustomer(req.user.id, orderId, body?.reason ?? '');
  }

  @Get('orders/:orderId/refund-request')
  @Roles(UserRole.CUSTOMER)
  getCustomerRefundRequest(@Req() req: RequestWithUser, @Param('orderId') orderId: string) {
    return this.payments.getCustomerRefundRequest(req.user.id, orderId);
  }

  @Get('admin/stale-paystack')
  @Roles(UserRole.ADMIN)
  listStalePaystackPayments() {
    return this.payments.listStalePaystackPaymentsForAdmin();
  }

  @Post('admin/stale-paystack/:paymentId/verify')
  @Roles(UserRole.ADMIN)
  verifyStalePaystackPayment(@Req() req: RequestWithUser, @Param('paymentId') paymentId: string) {
    return this.payments.verifyStalePaystackPaymentForAdmin(req.user.id, paymentId);
  }

  @Get('admin/ledger-reconciliation')
  @Roles(UserRole.ADMIN)
  listSettlementReconciliation() {
    return this.payments.listSettlementReconciliationForAdmin();
  }

  @Post('admin/:paymentId/reconcile-ledger')
  @Roles(UserRole.ADMIN)
  reconcileSettlementLedger(@Req() req: RequestWithUser, @Param('paymentId') paymentId: string) {
    return this.payments.reconcileSettlementLedgerForAdmin(req.user.id, paymentId);
  }

  @Get('admin/manual')
  @Roles(UserRole.ADMIN)
  listManualPayments() {
    return this.payments.listManualPaymentsForAdmin();
  }

  @Post('admin/manual/:paymentId/confirm')
  @Roles(UserRole.ADMIN)
  confirmManualPayment(@Req() req: RequestWithUser, @Param('paymentId') paymentId: string) {
    return this.payments.confirmManualPayment(req.user.id, paymentId);
  }

  @Get('admin/refunds')
  @Roles(UserRole.ADMIN)
  listRefundRequests() {
    return this.payments.listRefundRequestsForAdmin();
  }

  @Post('admin/:paymentId/refund')
  @Roles(UserRole.ADMIN)
  requestRefund(@Req() req: RequestWithUser, @Param('paymentId') paymentId: string, @Body() body: { reason?: string }) {
    return this.payments.requestRefundForAdmin(req.user.id, paymentId, body.reason ?? '');
  }

  @Patch('admin/refunds/:refundId')
  @Roles(UserRole.ADMIN)
  updateRefund(
    @Req() req: RequestWithUser,
    @Param('refundId') refundId: string,
    @Body() body: { status?: RefundStatus; externalReference?: string; resolutionNote?: string },
  ) {
    return this.payments.updateRefundRequestForAdmin(
      req.user.id, refundId, body.status as RefundStatus,
      body.externalReference, body.resolutionNote,
    );
  }

  @Post('paystack/verify/:reference')
  @Roles(UserRole.CUSTOMER)
  verify(@Req() req: RequestWithUser, @Param('reference') reference: string) {
    return this.payments.verifyForCustomer(req.user.id, reference);
  }

  @Public()
  @Post('paystack/webhook')
  @HttpCode(200)
  async webhook(@Req() req: RequestWithUser, @Body() body: any, @Headers('paystack-signature') modernSignature?: string, @Headers('x-paystack-signature') legacySignature?: string) {
    const result = await this.payments.handleWebhook(body, req.rawBody, modernSignature, legacySignature);
    if (typeof body?.event === 'string' && body.event.startsWith('transfer.') && this.payouts) {
      await this.payouts.handlePaystackTransferWebhook(body.event, body.data);
    }
    return result;
  }
}
