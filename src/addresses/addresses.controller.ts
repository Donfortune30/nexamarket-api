import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { AddressesService } from './addresses.service';
import { AddressDto } from './dto/address.dto';

type AuthenticatedRequest = { user: { id: string } };

@Controller('addresses')
@Roles(UserRole.CUSTOMER)
export class AddressesController {
  constructor(private readonly addresses: AddressesService) {}
  @Get() list(@Req() req: AuthenticatedRequest) { return this.addresses.list(req.user.id); }
  @Post() create(@Req() req: AuthenticatedRequest, @Body() dto: AddressDto) { return this.addresses.create(req.user.id, dto); }
  @Patch(':id') update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: AddressDto) { return this.addresses.update(req.user.id, id, dto); }
  @Patch(':id/default') setDefault(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.addresses.setDefault(req.user.id, id); }
  @Delete(':id') remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.addresses.remove(req.user.id, id); }
}
