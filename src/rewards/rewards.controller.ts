import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { RewardsService } from './rewards.service';

type RequestWithUser = { user: { id: string } };

@Controller('rewards')
export class RewardsController {
  constructor(private readonly rewards: RewardsService) {}

  @Get('me')
  @Roles(UserRole.CUSTOMER)
  dashboard(@Req() req: RequestWithUser) {
    return this.rewards.dashboard(req.user.id);
  }

  @Get('admin/program')
  @Roles(UserRole.ADMIN)
  getProgram() {
    return this.rewards.getProgram();
  }

  @Patch('admin/program')
  @Roles(UserRole.ADMIN)
  updateProgram(@Req() req: RequestWithUser, @Body() body: Record<string, unknown>) {
    return this.rewards.updateProgram(req.user.id, body);
  }
}
