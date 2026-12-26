import { Controller, Delete, Get, Param, Patch, Query, Req, Body } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { UsersService } from './users.service';
import { ManageCustomerStatusDto } from './dto/manage-customer-status.dto';
import { UpdateCustomerProfileDto } from './dto/update-customer-profile.dto';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Patch('me')
  updateOwnProfile(@Req() req: { user: { id: string } }, @Body() dto: UpdateCustomerProfileDto) {
    return this.users.updateOwnProfile(req.user.id, dto);
  }

  @Get('admin/customers/summary')
  @Roles(UserRole.ADMIN)
  customerRegistrationSummary() {
    return this.users.customerRegistrationSummary();
  }

  @Get('admin/customers')
  @Roles(UserRole.ADMIN)
  listCustomers(@Query('q') query?: string, @Query('status') status?: string, @Query('page') page?: string, @Query('role') role?: string) {
    return this.users.listCustomers(query, status, page, role);
  }

  @Patch('admin/customers/:id')
  @Roles(UserRole.ADMIN)
  updateCustomerProfile(@Req() req: { user: { id: string } }, @Param('id') id: string, @Body() dto: UpdateCustomerProfileDto) {
    return this.users.updateCustomerProfile(req.user.id, id, dto);
  }


  @Delete('admin/customers/:id')
  @Roles(UserRole.ADMIN)
  deleteCustomerAccount(@Req() req: { user: { id: string } }, @Param('id') id: string, @Body('confirmation') confirmation: string) {
    return this.users.deleteCustomerAccount(req.user.id, id, confirmation);
  }

  @Patch('admin/customers/:id/status')
  @Roles(UserRole.ADMIN)
  changeCustomerStatus(@Req() req: { user: { id: string } }, @Param('id') id: string, @Body() dto: ManageCustomerStatusDto) {
    return this.users.changeCustomerStatus(req.user.id, id, dto);
  }
}