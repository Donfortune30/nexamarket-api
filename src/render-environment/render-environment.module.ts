import { Module } from '@nestjs/common';
import { RenderEnvironmentController } from './render-environment.controller';
import { RenderEnvironmentService } from './render-environment.service';

@Module({ controllers: [RenderEnvironmentController], providers: [RenderEnvironmentService] })
export class RenderEnvironmentModule {}
