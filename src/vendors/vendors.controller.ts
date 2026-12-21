import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { ApplyVendorDto } from './dto/apply-vendor.dto';
import { ReviewVendorDto } from './dto/review-vendor.dto';
import { ManageVendorStatusDto } from './dto/manage-vendor-status.dto';
import { UpdateVendorProfileDto } from './dto/update-vendor-profile.dto';
import { ResubmitVendorApplicationDto } from './dto/resubmit-vendor-application.dto';
import { SubmitBusinessVerificationDto } from './dto/submit-business-verification.dto';
import { ReviewBusinessVerificationDto } from './dto/review-business-verification.dto';
import { VendorsService } from './vendors.service';

@Controller('vendors')
export class VendorsController {
  constructor(private readonly vendors: VendorsService) {}

  @Post('apply')
  @Roles(UserRole.CUSTOMER)
  apply(@Req() req: { user: { id: string } }, @Body() dto: ApplyVendorDto) {
    return this.vendors.apply(req.user.id, dto);
  }

  @Patch('application')
  @Roles(UserRole.CUSTOMER)
  resubmitApplication(@Req() req: { user: { id: string } }, @Body() dto: ResubmitVendorApplicationDto) {
    return this.vendors.resubmitRejectedApplication(req.user.id, dto);
  }

  @Get('business-verification')
  @Roles(UserRole.CUSTOMER, UserRole.VENDOR)
  getBusinessVerification(@Req() req: { user: { id: string } }) {
    return this.vendors.getBusinessVerification(req.user.id);
  }

  @Post('business-verification/document')
  @Roles(UserRole.CUSTOMER, UserRole.VENDOR)
  @UseInterceptors(FileInterceptor('document', { limits: { fileSize: 5 * 1024 * 1024 } }))
  uploadBusinessDocument(
    @Req() req: { user: { id: string } },
    @UploadedFile() file: { buffer: Buffer; mimetype: string; size: number },
  ) {
    return this.vendors.uploadBusinessDocument(req.user.id, file);
  }

  @Post('business-verification')
  @Roles(UserRole.CUSTOMER, UserRole.VENDOR)
  submitBusinessVerification(@Req() req: { user: { id: string } }, @Body() dto: SubmitBusinessVerificationDto) {
    return this.vendors.submitBusinessVerification(req.user.id, dto);
  }

  @Get('dashboard')
  @Roles(UserRole.VENDOR)
  getDashboard(@Req() req: { user: { id: string } }) {
    return this.vendors.getDashboard(req.user.id);
  }

  @Get('me')
  getMine(@Req() req: { user: { id: string } }) {
    return this.vendors.getMine(req.user.id);
  }

  @Get('admin/applications')
  @Roles(UserRole.ADMIN)
  listApplications(@Query() query: Record<string, string | undefined>) {
    return this.vendors.listApplications(query);
  }

  @Get('admin/business-verifications')
  @Roles(UserRole.ADMIN)
  listBusinessVerifications(@Query() query: Record<string, string | undefined>) {
    return this.vendors.listBusinessVerifications(query);
  }

  @Get('admin/business-verifications/:id/document')
  @Roles(UserRole.ADMIN)
  getBusinessDocument(@Param('id') id: string) {
    return this.vendors.getBusinessDocumentUrl(id);
  }

  @Patch('admin/business-verifications/:id/review')
  @Roles(UserRole.ADMIN)
  reviewBusinessVerification(@Req() req: { user: { id: string } }, @Param('id') id: string, @Body() dto: ReviewBusinessVerificationDto) {
    return this.vendors.reviewBusinessVerification(req.user.id, id, dto);
  }

  @Patch('admin/:id/profile')
  @Roles(UserRole.ADMIN)
  updateVendorProfile(@Param('id') id: string, @Body() dto: UpdateVendorProfileDto) {
    return this.vendors.updateVendorProfile(id, dto);
  }

  @Patch('admin/:id/status')
  @Roles(UserRole.ADMIN)
  changeStatus(
    @Req() req: { user: { id: string } },
    @Param('id') id: string,
    @Body() dto: ManageVendorStatusDto,
  ) {
    return this.vendors.changeStatus(req.user.id, id, dto);
  }


  @Get('ledger')
  @Roles(UserRole.VENDOR)
  getMyLedger(@Req() req: { user: { id: string } }, @Query() query: Record<string, string | undefined>) {
    return this.vendors.getMyLedger(req.user.id, query);
  }

  @Get('admin/ledger')
  @Roles(UserRole.ADMIN)
  listLedgerForAdmin(@Query() query: Record<string, string | undefined>) {
    return this.vendors.listLedgerForAdmin(query);
  }

  @Get()
  @Public()
  listPublic(@Query() query: Record<string, string | undefined>) {
    return this.vendors.listPublicStores(query);
  }

  @Get(':slug')
  @Public()
  getPublicStore(@Param('slug') slug: string) {
    return this.vendors.getPublicStore(slug);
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
