import { BadRequestException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ProductImportStatus, ProductStatus, VendorStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { isIP } from 'net';
import { PrismaService } from '../prisma/prisma.service';

const MAX_BYTES=2*1024*1024, MAX_ROWS=1000;
function parseCsv(s:string):string[][]{
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
 for(let i=0;i<s.length;i++){const c=s[i];
  if(c==='"'&&quoted&&s[i+1]==='"'){cell+='"';i++;}
  else if(c==='"')quoted=!quoted;
  else if(c===','&&!quoted){row.push(cell.trim());cell='';}
  else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&s[i+1]==='\n')i++;row.push(cell.trim());cell='';if(row.some(Boolean))rows.push(row);row=[];}
  else cell+=c;
  if(cell.length>10000)throw new BadRequestException('CSV field exceeds 10,000 characters.');
 }
 if(quoted)throw new BadRequestException('CSV contains an unclosed quoted field.');
 row.push(cell.trim());if(row.some(Boolean))rows.push(row);return rows;
}
function safeUrl(raw:string):URL{
 let u:URL;try{u=new URL(raw);}catch{throw new BadRequestException('Invalid supplier feed URL.');}
 if(u.protocol!=='https:'||u.username||u.password)throw new BadRequestException('Supplier feed must use HTTPS without embedded credentials.');
 const h=u.hostname.toLowerCase().replace(/^\[|\]$/g,'');
 if(h==='localhost'||h.endsWith('.localhost')||h.endsWith('.local')||h==='metadata.google.internal')throw new BadRequestException('Local feed hosts are blocked.');
 if(isIP(h)){const p=h.split('.').map(Number);if(p.length===4&&(p[0]===10||p[0]===127||p[0]===0||(p[0]===169&&p[1]===254)||(p[0]===172&&p[1]>=16&&p[1]<=31)||(p[0]===192&&p[1]===168)))throw new BadRequestException('Private feed addresses are blocked.');if(h==='::1'||h.startsWith('fc')||h.startsWith('fd')||h.startsWith('fe80:'))throw new BadRequestException('Private feed addresses are blocked.');}
 return u;
}
@Injectable()
export class ProductImportsService implements OnModuleInit, OnModuleDestroy{
 private startupTimer?:NodeJS.Timeout;
 private syncTimer?:NodeJS.Timeout;
 private syncing=false;
 constructor(private readonly prisma:PrismaService){}
 onModuleInit(){this.startupTimer=setTimeout(()=>void this.syncActiveSources(),60_000);this.startupTimer.unref?.();this.syncTimer=setInterval(()=>void this.syncActiveSources(),6*60*60*1000);this.syncTimer.unref?.();}
 onModuleDestroy(){if(this.startupTimer)clearTimeout(this.startupTimer);if(this.syncTimer)clearInterval(this.syncTimer);}
 private async syncActiveSources(){if(this.syncing)return;this.syncing=true;try{const sources=await this.prisma.productImportSource.findMany({where:{isActive:true,feedUrl:{not:null}},select:{id:true}});for(const source of sources){try{await this.importFeed(source.id);}catch(error){/* Continue with other suppliers when one feed fails. */}}}catch(error){/* Retry database or network failures during the next scheduled pass. */}finally{this.syncing=false;}}

 listSources(){return this.prisma.productImportSource.findMany({orderBy:{createdAt:'desc'},include:{vendor:{select:{id:true,name:true,status:true}},_count:{select:{imports:true}}}});}
 async createSource(x:any){
  const name=String(x.name||'').trim(),markup=Number(x.markupPercent??0);
  if(!name||name.length>120)throw new BadRequestException('Source name is required (max 120 characters).');
  if(!Number.isFinite(markup)||markup<0||markup>500)throw new BadRequestException('Markup must be between 0 and 500%.');
  const vendor=await this.prisma.vendor.findFirst({where:{id:x.vendorId,status:VendorStatus.APPROVED},select:{id:true}});
  if(!vendor)throw new BadRequestException('Select an approved seller account to own imported listings.');
  if(x.feedUrl)safeUrl(x.feedUrl);
  return this.prisma.productImportSource.create({data:{name,vendorId:vendor.id,feedUrl:x.feedUrl||null,markupPercent:markup}});
 }
 async updateSource(id:string,x:any){
  const old=await this.prisma.productImportSource.findUnique({where:{id}});if(!old)throw new NotFoundException('Import source not found.');
  if(x.feedUrl)safeUrl(x.feedUrl);
  if(x.markupPercent!==undefined&&(!Number.isFinite(Number(x.markupPercent))||x.markupPercent<0||x.markupPercent>500))throw new BadRequestException('Markup must be between 0 and 500%.');
  return this.prisma.productImportSource.update({where:{id},data:{...(x.name!==undefined?{name:String(x.name).trim().slice(0,120)}:{}),...(x.feedUrl!==undefined?{feedUrl:x.feedUrl||null}:{}),...(x.markupPercent!==undefined?{markupPercent:Number(x.markupPercent)}:{}),...(x.isActive!==undefined?{isActive:Boolean(x.isActive)}:{})}});
 }
 async importFeed(id:string){
  const s=await this.prisma.productImportSource.findFirst({where:{id,isActive:true}});
  if(!s)throw new NotFoundException('Active source not found.');if(!s.feedUrl)throw new BadRequestException('Configure an HTTPS CSV feed URL first.');
  const r=await fetch(safeUrl(s.feedUrl),{signal:AbortSignal.timeout(15000),redirect:'error',headers:{accept:'text/csv,text/plain'}});
  if(!r.ok)throw new BadRequestException(`Supplier feed returned HTTP ${r.status}.`);
  if(Number(r.headers.get('content-length')||0)>MAX_BYTES)throw new BadRequestException('Feed exceeds 2 MB.');
  const csv=await r.text();if(Buffer.byteLength(csv)>MAX_BYTES)throw new BadRequestException('Feed exceeds 2 MB.');
  const result=await this.processCsv(id,csv);await this.prisma.productImportSource.update({where:{id},data:{lastImportedAt:new Date()}});return result;
 }
 async importCsv(id:string,csv:string){
  if(typeof csv!=='string'||Buffer.byteLength(csv)>MAX_BYTES)throw new BadRequestException('CSV is required and limited to 2 MB.');
  const s=await this.prisma.productImportSource.findFirst({where:{id,isActive:true}});if(!s)throw new NotFoundException('Active source not found.');
  return this.processCsv(id,csv);
 }
 private async processCsv(sourceId:string,csv:string){
  const rows=parseCsv(csv);if(rows.length<2)throw new BadRequestException('CSV needs headers and at least one product.');
  const hs=rows[0].map(x=>x.toLowerCase().replace(/[^a-z0-9]/g,'')),ix=(...keys:string[])=>hs.findIndex(x=>keys.includes(x));
  const c={id:ix('id','sku','externalid','productid'),name:ix('name','title','productname'),price:ix('price','cost'),stock:ix('stock','quantity','inventory'),desc:ix('description','details'),images:ix('images','imageurls','image'),category:ix('category','categoryname'),currency:ix('currency')};
  if(c.id<0||c.name<0||c.price<0)throw new BadRequestException('Required CSV columns: id/SKU, name/title, price.');
  const src=await this.prisma.productImportSource.findUnique({where:{id:sourceId}});if(!src)throw new NotFoundException('Source not found.');
  if(!await this.prisma.vendor.findFirst({where:{id:src.vendorId,status:VendorStatus.APPROVED},select:{id:true}}))throw new BadRequestException('Assigned seller is no longer approved.');
  let created=0,updated=0,skipped=0;const batch=rows.slice(1,MAX_ROWS+1);
  for(const row of batch){
   const v=(n:number)=>n<0?'':(row[n]||'').trim(),externalId=v(c.id).slice(0,180),name=v(c.name).slice(0,180),price=Number(v(c.price)),stock=Number(v(c.stock)||0);
   if(!externalId||!name||!Number.isFinite(price)||price<=0||price>1e11||!Number.isFinite(stock)){skipped++;continue;}
   if((v(c.currency)||'NGN').toUpperCase()!=='NGN'){skipped++;continue;}
   const images=v(c.images).split(/[|;]/).map(x=>x.trim()).filter(x=>{try{return new URL(x).protocol==='https:';}catch{return false;}}).slice(0,10);
   const data={name,description:v(c.desc).slice(0,5000)||null,sourcePrice:price,proposedPrice:Math.round(price*(1+Number(src.markupPercent)/100)*100)/100,stock:Math.max(0,Math.min(1000000,Math.floor(stock))),images,categoryHint:v(c.category).slice(0,120)||null,currency:'NGN',status:ProductImportStatus.PENDING,reviewNote:null,reviewedAt:null,reviewedById:null,productId:null};
   const prior=await this.prisma.importedProduct.findUnique({where:{sourceId_externalId:{sourceId,externalId}}});
   if(prior?.status===ProductImportStatus.APPROVED){skipped++;continue;}
   if(prior){await this.prisma.importedProduct.update({where:{id:prior.id},data});updated++;}
   else{await this.prisma.importedProduct.create({data:{...data,sourceId,externalId}});created++;}
  }
  return {created,updated,skipped,processed:batch.length,limitReached:rows.length-1>MAX_ROWS,message:'Imported products are held for admin review; none are visible in the storefront yet.'};
 }

 async stagePrintfulProduct(sourceId:string, product:any){
  const source=await this.prisma.productImportSource.findFirst({where:{id:sourceId,isActive:true},include:{vendor:{select:{id:true,status:true}}}});
  if(!source||source.vendor.status!==VendorStatus.APPROVED)throw new BadRequestException('Select an active Printful import source assigned to an approved seller.');
  const variants=Array.isArray(product?.variants)?product.variants:[];
  const images=[product?.thumbnail,...variants.flatMap((v:any)=>Array.isArray(v.files)?v.files.map((f:any)=>f.preview_url||f.thumbnail_url||f.url):[])].filter((u:any):u is string=>typeof u==='string'&&/^https:\/\//i.test(u)).filter((u:string,i:number,a:string[])=>a.indexOf(u)===i).slice(0,10);
  if(images.length<3)throw new BadRequestException('Printful returned fewer than three distinct HTTPS product images. This item cannot enter the review queue until sufficient genuine product images are available.');
  const priced=variants.find((v:any)=>Number(v.retailPrice)>0);
  if(!priced)throw new BadRequestException('Printful did not return a valid retail price for any synced variant.');
  const currency=String(priced.currency||'').toUpperCase();let sourcePrice=Number(priced.retailPrice),sourcePriceUsd:number|null=null,exchangeRate:number|null=null;
  if(currency==='USD'){
   const rate=await this.prisma.supplierExchangeRate.findUnique({where:{id:'USD_NGN'}});
   if(!rate||Number(rate.rate)<=0)throw new BadRequestException('A cached USD-to-NGN exchange rate is required before staging this Printful product.');
   sourcePriceUsd=sourcePrice;exchangeRate=Number(rate.rate);sourcePrice=Math.round(sourcePrice*exchangeRate*100)/100;
  }else if(currency!=='NGN')throw new BadRequestException('Only Printful NGN or USD retail prices can currently be staged.');
  const name=String(product?.name||'').trim().slice(0,180);if(!name)throw new BadRequestException('Printful product has no usable name.');
  const externalId='printful:'+String(product.id||'').trim();if(!/^printful:\\d+$/.test(externalId))throw new BadRequestException('Invalid Printful store product ID.');
  const proposedPrice=Math.round(sourcePrice*(1+Number(source.markupPercent)/100)*100)/100;
  const data={name,description:null,sourcePrice,sourcePriceUsd,exchangeRate,proposedPrice,currency:'NGN',stock:Math.max(0,Math.min(1000000,variants.reduce((n:number,v:any)=>n+(Number(v.availability==='active'?1:0)),0))),images,categoryHint:'Print-on-demand',status:ProductImportStatus.PENDING,reviewNote:null,reviewedAt:null,reviewedById:null,productId:null};
  const prior=await this.prisma.importedProduct.findUnique({where:{sourceId_externalId:{sourceId,externalId}}});
  if(prior?.status===ProductImportStatus.APPROVED)return {status:'already-imported',id:prior.id,message:'This Printful product is already published.'};
  if(prior)return this.prisma.importedProduct.update({where:{id:prior.id},data});
  return this.prisma.importedProduct.create({data:{...data,sourceId,externalId}});
 }
 listQueue(){return this.prisma.importedProduct.findMany({orderBy:{createdAt:'desc'},take:200,include:{source:{select:{id:true,name:true,vendor:{select:{id:true,name:true}}}}}});}
 async review(adminId:string,id:string,x:any){
  const item=await this.prisma.importedProduct.findUnique({where:{id},include:{source:true}});if(!item)throw new NotFoundException('Imported product not found.');
  if(item.status!==ProductImportStatus.PENDING)throw new BadRequestException('Import has already been reviewed.');
  if(x.decision==='reject')return this.prisma.importedProduct.update({where:{id},data:{status:ProductImportStatus.REJECTED,reviewNote:String(x.note||'').slice(0,1000)||null,reviewedById:adminId,reviewedAt:new Date()}});
  if(x.decision!=='approve')throw new BadRequestException('Decision must be approve or reject.');
  if(item.images.length<3)throw new BadRequestException('At least three HTTPS product images are required before approval.');
  if(x.categoryId&&!await this.prisma.category.findUnique({where:{id:x.categoryId},select:{id:true}}))throw new BadRequestException('Category does not exist.');
  if(!await this.prisma.vendor.findFirst({where:{id:item.source.vendorId,status:VendorStatus.APPROVED},select:{id:true}}))throw new BadRequestException('Assigned seller is not approved.');
  const slug=(item.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,65)||'imported-product')+'-'+randomBytes(4).toString('hex');
  return this.prisma.$transaction(async tx=>{
   const p=await tx.product.create({data:{vendorId:item.source.vendorId,categoryId:x.categoryId||null,name:item.name,slug,description:item.description,price:item.proposedPrice,currency:'NGN',stock:item.stock,status:ProductStatus.ACTIVE,images:item.images}});
   await tx.productStockAdjustment.create({data:{productId:p.id,vendorId:item.source.vendorId,previousStock:0,newStock:item.stock,quantityDelta:item.stock,changedById:adminId,actorRole:'ADMIN',reason:'Initial stock imported from supplier feed.'}});
   return tx.importedProduct.update({where:{id},data:{status:ProductImportStatus.APPROVED,productId:p.id,reviewNote:String(x.note||'').slice(0,1000)||null,reviewedById:adminId,reviewedAt:new Date()}});
  });
 }
}