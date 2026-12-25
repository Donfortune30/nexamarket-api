import { Module } from '@nestjs/common';
import { NexaMailAdminController } from './nexamail-admin.controller';
import { NexaMailAdminService } from './nexamail-admin.service';
@Module({controllers:[NexaMailAdminController],providers:[NexaMailAdminService]})
export class NexaMailAdminModule {}
