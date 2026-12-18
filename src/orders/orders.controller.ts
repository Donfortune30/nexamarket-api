import { BadRequestException, Controller, Get, Headers, Param, Post, Body, Req } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrdersService } from './orders.service';

type AuthenticatedRequest = { user: { id: string } };

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: CreateOrderDto,
  ) {
    if (!idempotencyKey || !isUUID(idempotencyKey)) {
      throw new BadRequestException('A valid UUID Idempotency-Key header is required.');
    }
    return this.orders.create(request.user.id, idempotencyKey, dto);
  }

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.orders.listForCustomer(request.user.id);
  }

  @Get(':id')
  get(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.orders.getForCustomer(request.user.id, id);
  }
}
