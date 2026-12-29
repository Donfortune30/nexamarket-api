import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { ProductImportsService } from './product-imports.service';
@Controller('admin/product-imports')
@Roles(UserRole.ADMIN)
export class ProductImportsController {
 constructor(private readonly service: ProductImportsService) {}
 @Get('sources') sources(){return this.service.listSources();}
 @Post('sources') create(@Body() body:any){return this.service.createSource(body);}
 @Patch('sources/:id') update(@Param('id') id:string,@Body() body:any){return this.service.updateSource(id,body);}
 @Post('sources/:id/import') run(@Param('id') id:string){return this.service.importFeed(id);}
 @Post('csv') csv(@Body() body:{sourceId:string;csv:string}){return this.service.importCsv(body.sourceId,body.csv);}
 @Get('queue') queue(){return this.service.listQueue();}
 @Patch(':id/review') review(@Req() req:{user:{id:string}},@Param('id') id:string,@Body() body:any){return this.service.review(req.user.id,id,body);}
}