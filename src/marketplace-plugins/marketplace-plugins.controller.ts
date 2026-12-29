import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { MarketplacePluginsService } from './marketplace-plugins.service';
import { MarketplacePluginRuntimeService } from './marketplace-plugin-runtime.service';
import { validateNexaPluginManifest, NEXAMARKET_PLUGIN_SDK } from './plugin-developer.contract';
@Controller('admin/plugins')
@Roles(UserRole.ADMIN)
export class MarketplacePluginsController {
 constructor(private readonly plugins:MarketplacePluginsService, private readonly runtime:MarketplacePluginRuntimeService) {}
 @Get('catalog') catalog(){return this.plugins.catalog();}
 @Get('developer/sdk') sdk(){return NEXAMARKET_PLUGIN_SDK;}
 @Post('developer/validate-manifest') validateManifest(@Body() body:{manifest:unknown}){return validateNexaPluginManifest(body?.manifest);}
 @Post('developer/submissions') submitDeveloperPlugin(@Body() body:any,@Req() req:{user?:{id?:string}}){return this.plugins.submitDeveloperPlugin(body,req.user?.id??'admin');}
 @Get('developer/submissions') developerSubmissions(@Query('status') status?:string){return this.plugins.developerSubmissions(status);}
 @Patch('developer/submissions/:id/review') reviewDeveloperSubmission(@Param('id') id:string,@Body() body:{status:string;reviewNote?:string;adapterReference?:string},@Req() req:{user?:{id?:string}}){return this.plugins.reviewDeveloperSubmission(id,body,req.user?.id??'admin');}
 @Get() list(){return this.plugins.list();}
 @Post(':slug/install') install(@Param('slug') slug:string){return this.plugins.install(slug);}
 @Patch(':slug/config') configure(@Param('slug') slug:string,@Body() body:{config:Record<string,unknown>}){return this.plugins.configure(slug,body?.config??{});}
 @Post(':slug/enable') enable(@Param('slug') slug:string){return this.plugins.setEnabled(slug,true);}
 @Post(':slug/disable') disable(@Param('slug') slug:string){return this.plugins.setEnabled(slug,false);}
 @Get(':slug/health') health(@Param('slug') slug:string){return this.runtime.health(slug);}
 @Post(':slug/actions/:action') execute(@Param('slug') slug:string,@Param('action') action:string,@Body() body:Record<string,unknown>,@Req() req:{user?:{id?:string}}){return this.runtime.execute(slug,action,body??{},req.user?.id);}
 @Get(':slug/executions') executions(@Param('slug') slug:string){return this.runtime.executions(slug);}
 @Delete(':slug') uninstall(@Param('slug') slug:string){return this.plugins.uninstall(slug);}
}
