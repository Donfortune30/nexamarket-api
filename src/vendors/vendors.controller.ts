import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ApplyVendorDto } from './dto/apply-vendor.dto';
import { ReviewVendorDto } from './dto/review-vendor.dto';
import { VendorsService } from './vendors.service';

@Controller('vendors')
@UseGuards(JwtAuthGuard)
export class VendorsController {
  constructor(private readonly vendors: VendorsService) {}

  @Post('apply')
  @Roles(UserRole.CUSTOMER)
  apply(@Req() req: { user: { id: string } }, @Body() dto: ApplyVendorDto) {
    return this.vendors.apply(req.user.id, dto);
  }

  @Get('me')
  getMine(@Req() req: { user: { id: string } }) {
    return this.vendors.getMine(req.user.id);
  }

  @Get('admin/applications')
  @Roles(UserRole.ADMIN)
  listApplications(@Query('status') status?: string) {
    return this.vendors.listApplications(status);
  }

  @Patch('admin/:id/review')
  @Roles(UserRole.ADMIN)
  review(
    @Req() req: { user: { id: string } },
    @Param('id') id: string,
    @Body() dto: ReviewVendorDto,
  ) {
    return this.vendors.review(req.user.id, id, dto);
  }
}
