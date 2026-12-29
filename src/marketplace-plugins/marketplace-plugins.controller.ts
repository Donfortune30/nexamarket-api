import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { MarketplacePluginsService } from './marketplace-plugins.service';
import { MarketplacePluginRuntimeService } from './marketplace-plugin-runtime.service';
@Controller('admin/plugins')
@Roles(UserRole.ADMIN)
export class MarketplacePluginsController {
 constructor(private readonly plugins:MarketplacePluginsService, private readonly runtime:MarketplacePluginRuntimeService) {}
 @Get('catalog') catalog(){return this.plugins.catalog();}
 @Get() list(){return this.plugins.list();}
 @Post(':slug/install') install(@Param('slug') slug:string){return this.plugins.install(slug);}
 @Patch(':slug/config') configure(@Param('slug') slug:string,@Body() body:{config:Record<string,unknown>}){return this.plugins.configure(slug,body?.config??{});}
 @Post(':slug/enable') enable(@Param('slug') slug:string){return this.plugins.setEnabled(slug,true);}
 @Post(':slug/disable') disable(@Param('slug') slug:string){return this.plugins.setEnabled(slug,false);}
 @Get(':slug/health') health(@Param('slug') slug:string){return this.runtime.health(slug);}
 @Post(':slug/actions/:action') execute(@Param('slug') slug:string,@Param('action') action:string,@Body() body:Record<string,unknown>){return this.runtime.execute(slug,action,body??{});}
 @Delete(':slug') uninstall(@Param('slug') slug:string){return this.plugins.uninstall(slug);}
}
