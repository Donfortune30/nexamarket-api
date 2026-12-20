import { Controller, Post, Param, Req, Body, Headers, HttpCode, Get, Patch } from '@nestjs/common';
import { UserRole, RefundStatus } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { PaymentsService } from './payments.service';

type RequestWithUser = { user: { id: string }; rawBody?: Buffer };

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('orders/:orderId/initialize')
  initialize(@Req() req: RequestWithUser, @Param('orderId') orderId: string) {
    return this.payments.initialize(req.user.id, orderId);
  }

  @Post('orders/:orderId/bank-transfer-reference')
  submitTransferReference(@Req() req: RequestWithUser, @Param('orderId') orderId: string, @Body() body: { reference?: string }) {
    return this.payments.submitTransferReference(req.user.id, orderId, body.reference ?? '');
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
  verify(@Req() req: RequestWithUser, @Param('reference') reference: string) {
    return this.payments.verifyForCustomer(req.user.id, reference);
  }

  @Public()
  @Post('paystack/webhook')
  @HttpCode(200)
  webhook(@Req() req: RequestWithUser, @Body() body: any, @Headers('paystack-signature') modernSignature?: string, @Headers('x-paystack-signature') legacySignature?: string) {
    return this.payments.handleWebhook(body, req.rawBody, modernSignature, legacySignature);
  }
}
