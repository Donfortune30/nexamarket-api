import { Controller, Post, Param, Req, Body, Headers, HttpCode } from '@nestjs/common';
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
