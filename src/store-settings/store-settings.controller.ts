import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { StoreSettingsService } from './store-settings.service';
import { UpdateStoreSettingsDto } from './update-store-settings.dto';

@Controller('store-settings')
export class StoreSettingsController {
  constructor(private readonly settings: StoreSettingsService) {}

  @Get()
  @Public()
  getPublicSettings() { return this.settings.getPublic(); }

  @Get('admin')
  @Roles(UserRole.ADMIN)
  getAdminSettings() { return this.settings.getAdmin(); }

  @Get('admin/launch-readiness')
  @Roles(UserRole.ADMIN)
  getAdminLaunchReadiness() { return this.settings.getAdminLaunchReadiness(); }

  @Patch('admin')
  @Roles(UserRole.ADMIN)
  update(@Req() req: { user: { id: string } }, @Body() dto: UpdateStoreSettingsDto) {
    return this.settings.update(req.user.id, dto);
  }
}
