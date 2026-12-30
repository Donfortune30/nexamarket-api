import { BadRequestException, Controller, Get, Headers, Param, Post, Body, Req, Patch, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { UpdateVendorOrderStatusDto } from './dto/update-vendor-order-status.dto';
import { CreateAdminOrderCaseDto } from './dto/create-admin-order-case.dto';
import { CreateCustomerOrderCaseDto } from './dto/create-customer-order-case.dto';
import { UpdateAdminOrderCaseDto } from './dto/update-admin-order-case.dto';
import { RespondVendorOrderCaseDto } from './dto/respond-vendor-order-case.dto';
import { CreateCustomerReturnDto } from './dto/create-customer-return.dto';
import { UpdateVendorReturnDto } from './dto/update-vendor-return.dto';
import { UpdateAdminReturnDto } from './dto/update-admin-return.dto';
import { isUUID } from 'class-validator';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrdersService } from './orders.service';

type AuthenticatedRequest = { user: { id: string } };

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get(':id/invoice')
  @Roles(UserRole.CUSTOMER)
  getCustomerInvoice(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.orders.getCustomerInvoice(request.user.id, id);
  }

  @Get('returns')
  @Roles(UserRole.CUSTOMER)
  listCustomerReturns(@Req() request: AuthenticatedRequest) {
    return this.orders.listCustomerReturns(request.user.id);
  }

  @Post(':orderId/vendor-orders/:vendorOrderId/returns')
  @Roles(UserRole.CUSTOMER)
  createCustomerReturn(
    @Req() request: AuthenticatedRequest,
    @Param('orderId') orderId: string,
    @Param('vendorOrderId') vendorOrderId: string,
    @Body() dto: CreateCustomerReturnDto,
  ) {
    return this.orders.createCustomerReturn(request.user.id, orderId, vendorOrderId, dto);
  }

  @Patch('returns/:returnId/dispatch')
  @Roles(UserRole.CUSTOMER)
  dispatchCustomerReturn(@Req() request: AuthenticatedRequest, @Param('returnId') returnId: string) {
    return this.orders.dispatchCustomerReturn(request.user.id, returnId);
  }

  @Get('vendor/returns')
  @Roles(UserRole.VENDOR)
  listVendorReturns(@Req() request: AuthenticatedRequest) {
    return this.orders.listVendorReturns(request.user.id);
  }

  @Patch('vendor/returns/:returnId')
  @Roles(UserRole.VENDOR)
  updateVendorReturn(@Req() request: AuthenticatedRequest, @Param('returnId') returnId: string, @Body() dto: UpdateVendorReturnDto) {
    return this.orders.updateVendorReturn(request.user.id, returnId, dto);
  }

  @Get('admin/fulfilment-monitoring')
  @Roles(UserRole.ADMIN)
  getAdminFulfilmentMonitoring(@Query('status') status?: string, @Query('limit') limit?: string) {
    return this.orders.getAdminFulfilmentMonitoring(status, limit);
  }

  @Get('admin/returns')
  @Roles(UserRole.ADMIN)
  listAdminReturns(@Query('status') status?: string) {
    return this.orders.listAdminReturns(status);
  }

  @Patch('admin/returns/:returnId')
  @Roles(UserRole.ADMIN)
  updateAdminReturn(@Req() request: AuthenticatedRequest, @Param('returnId') returnId: string, @Body() dto: UpdateAdminReturnDto) {
    return this.orders.updateAdminReturn(request.user.id, returnId, dto);
  }

  @Get('vendor')
  @Roles(UserRole.VENDOR)
  listForVendor(@Req() request: AuthenticatedRequest) {
    return this.orders.listForVendor(request.user.id);
  }

  @Patch('vendor/:id/status')
  @Roles(UserRole.VENDOR)
  updateVendorStatus(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateVendorOrderStatusDto) {
    return this.orders.updateVendorStatus(request.user.id, id, dto.status, dto);
  }

  @Get('admin')
  @Roles(UserRole.ADMIN)
  listForAdmin(
    @Query('status') status?: string,
    @Query('q') query?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('paymentStatus') paymentStatus?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.orders.listForAdmin({ status, paymentStatus, from, to, query, page, limit });
  }

  @Get('admin/cases')
  @Roles(UserRole.ADMIN)
  listAdminDisputeQueue(@Query('status') status?: string, @Query('page') page?: string, @Query('limit') limit?: string, @Query('q') query?: string) {
    return this.orders.listAdminDisputeQueue({ status, page, limit, query });
  }

  @Get('vendor/cases')
  @Roles(UserRole.VENDOR)
  listVendorOrderCases(@Req() request: AuthenticatedRequest) {
    return this.orders.listVendorOrderCases(request.user.id);
  }

  @Post('vendor/cases/:caseId/respond')
  @Roles(UserRole.VENDOR)
  respondToOrderCase(@Req() request: AuthenticatedRequest, @Param('caseId') caseId: string, @Body() dto: RespondVendorOrderCaseDto) {
    return this.orders.respondToOrderCase(request.user.id, caseId, dto.message);
  }

  @Get('admin/inventory-reconciliation')
  @Roles(UserRole.ADMIN)
  getAdminInventoryReconciliation(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.orders.getAdminInventoryReconciliation(page, limit);
  }

  @Get(':orderId/cases')
  @Roles(UserRole.CUSTOMER)
  listCustomerOrderCases(@Req() request: AuthenticatedRequest, @Param('orderId') orderId: string) {
    return this.orders.listCustomerOrderCases(request.user.id, orderId);
  }

  @Post(':orderId/cases')
  @Roles(UserRole.CUSTOMER)
  createCustomerOrderCase(@Req() request: AuthenticatedRequest, @Param('orderId') orderId: string, @Body() dto: CreateCustomerOrderCaseDto) {
    return this.orders.createCustomerOrderCase(request.user.id, orderId, dto);
  }

  @Get('admin/:orderId/cases')
  @Roles(UserRole.ADMIN)
  listAdminOrderCases(@Param('orderId') orderId: string) {
    return this.orders.listAdminOrderCases(orderId);
  }

  @Post('admin/:orderId/cases')
  @Roles(UserRole.ADMIN)
  createAdminOrderCase(@Req() request: AuthenticatedRequest, @Param('orderId') orderId: string, @Body() dto: CreateAdminOrderCaseDto) {
    return this.orders.createAdminOrderCase(request.user.id, orderId, dto);
  }

  @Patch('admin/cases/:caseId')
  @Roles(UserRole.ADMIN)
  updateAdminOrderCase(@Req() request: AuthenticatedRequest, @Param('caseId') caseId: string, @Body() dto: UpdateAdminOrderCaseDto) {
    return this.orders.updateAdminOrderCase(request.user.id, caseId, dto);
  }

  @Post()
  @Roles(UserRole.CUSTOMER)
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
  @Roles(UserRole.CUSTOMER)
  list(@Req() request: AuthenticatedRequest) {
    return this.orders.listForCustomer(request.user.id);
  }

  @Patch(':id/cancel')
  @Roles(UserRole.CUSTOMER)
  cancelPendingOrder(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.orders.cancelPendingOrder(request.user.id, id);
  }

  @Get(':id')
  @Roles(UserRole.CUSTOMER)
  get(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.orders.getForCustomer(request.user.id, id);
  }
}
