import { Controller, Param, Post, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { CustomerDeliveryConfirmationService } from './customer-delivery-confirmation.service';

type AuthenticatedRequest = { user: { id: string } };

@Controller('orders')
export class CustomerDeliveryConfirmationController {
  constructor(private readonly confirmations: CustomerDeliveryConfirmationService) {}

  @Post(':orderId/vendor-orders/:vendorOrderId/confirm-delivery')
  @Roles(UserRole.CUSTOMER)
  confirmDelivery(
    @Req() request: AuthenticatedRequest,
    @Param('orderId') orderId: string,
    @Param('vendorOrderId') vendorOrderId: string,
  ) {
    return this.confirmations.confirm(request.user.id, orderId, vendorOrderId);
  }
}
