import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { MarketplacePluginKind, MarketplacePluginStatus, MarketplacePluginSubmissionStatus } from '@prisma/client';
import { validateNexaPluginManifest } from './plugin-developer.contract';
import { getRegisteredPluginAdapterByReference } from './plugin-adapter.registry';
import { PrismaService } from '../prisma/prisma.service';
import { ECOSYSTEM_PLUGINS, PLUGIN_SURFACES } from './plugin-ecosystem.catalog';

const CATALOG = [
 {slug:'nexa-smart-promotions',name:'Nexa Smart Promotions',description:'First-party campaign scheduling, flash-sale placement and promotion rules.',kind:MarketplacePluginKind.NATIVE,category:'marketing',capabilities:['campaigns.manage','promotions.schedule'],actions:['process-due'],configFields:[],adapterReady:true,requiresCredentials:false},
 {slug:'nexa-inventory-automation',name:'Nexa Inventory Automation',description:'First-party stock thresholds, low-stock alerts and inventory automation.',kind:MarketplacePluginKind.NATIVE,category:'inventory',capabilities:['inventory.alerts','inventory.rules'],actions:['low-stock'],configFields:[],adapterReady:true,requiresCredentials:false},
 {slug:'nexa-seller-tools',name:'Nexa Seller Tools',description:'First-party seller productivity and marketplace workflow enhancements.',kind:MarketplacePluginKind.NATIVE,category:'marketplace',capabilities:['seller.insights','seller.workflow'],actions:['overview'],configFields:[],adapterReady:true,requiresCredentials:false},
 {slug:'cj-dropshipping',name:'CJdropshipping',description:'CJ product sourcing, catalogue search and import staging through the existing authorised CJ API adapter.',kind:MarketplacePluginKind.EXTERNAL,category:'suppliers',provider:'CJdropshipping',capabilities:['supplier.search','supplier.product_import'],actions:['status','search','import'],configFields:[],adapterReady:true,requiresCredentials:false},
 {slug:'printify',name:'Printify',description:'Printify print-on-demand catalogue, shop and fulfilment-provider discovery. Product artwork and order fulfilment remain a separate workflow.',kind:MarketplacePluginKind.EXTERNAL,category:'suppliers',provider:'Printify',capabilities:['supplier.catalogue','print_on_demand'],actions:['shops','blueprints','providers','variants'],configFields:['apiToken'],adapterReady:true,requiresCredentials:true},
 {slug:'printful',name:'Printful',description:'Printful print-on-demand catalogue and store discovery through its authorised private API token.',kind:MarketplacePluginKind.EXTERNAL,category:'suppliers',provider:'Printful',capabilities:['supplier.search','supplier.catalogue','supplier.product_import'],actions:['stores','products','product','store-products','store-product','stage-import'],configFields:['apiToken','storeId'],adapterReady:true,requiresCredentials:true},
 {slug:'paystack',name:'Paystack',description:'Payment provider integration; current NexaMarket payment flow remains authoritative.',kind:MarketplacePluginKind.EXTERNAL,category:'payments',provider:'Paystack',capabilities:['payments.initialize','payments.verify'],configFields:['secretKey'],adapterReady:false,requiresCredentials:true},
 {slug:'monnify',name:'Monnify',description:'Alternative payment provider adapter for authorised accounts.',kind:MarketplacePluginKind.EXTERNAL,category:'payments',provider:'Monnify',capabilities:['payments.initialize','payments.verify'],configFields:['apiKey','secretKey','contractCode'],adapterReady:false,requiresCredentials:true},
 {slug:'stripe',name:'Nexa Stripe Gateway',description:'Optional Stripe gateway for merchants with a legally eligible Stripe account in a supported country. Direct Nigerian merchant onboarding is not assumed.',kind:MarketplacePluginKind.EXTERNAL,category:'payments',provider:'Stripe',capabilities:['payments.initialize','payments.verify'],actions:['eligibility'],configFields:['publishableKey','secretKey','webhookSecret','accountCountry'],adapterReady:false,requiresCredentials:true,implementationStatus:'BLOCKED_BY_MERCHANT_ELIGIBILITY'},
 {slug:'paypal',name:'Nexa PayPal Gateway',description:'Optional PayPal Checkout gateway. Nigerian PayPal accounts linked through Paga do not currently support PayPal Checkout; merchant receiving eligibility must be confirmed before activation.',kind:MarketplacePluginKind.EXTERNAL,category:'payments',provider:'PayPal',capabilities:['payments.initialize','payments.verify'],actions:['eligibility'],configFields:['clientId','clientSecret','webhookId','accountCountry'],adapterReady:false,requiresCredentials:true,implementationStatus:'BLOCKED_BY_MERCHANT_ELIGIBILITY'},
 {slug:'termii',name:'Termii',description:'SMS and phone OTP delivery connector.',kind:MarketplacePluginKind.EXTERNAL,category:'communications',provider:'Termii',capabilities:['sms.send','otp.deliver'],configFields:['apiKey','senderId'],adapterReady:false,requiresCredentials:true},
 {slug:'brevo',name:'Brevo',description:'Transactional email delivery connector for NexaMail.',kind:MarketplacePluginKind.EXTERNAL,category:'communications',provider:'Brevo',capabilities:['email.send'],configFields:['apiKey'],adapterReady:false,requiresCredentials:true},
 {slug:'resend',name:'Resend',description:'Transactional email delivery connector for NexaMail.',kind:MarketplacePluginKind.EXTERNAL,category:'communications',provider:'Resend',capabilities:['email.send'],configFields:['apiKey'],adapterReady:false,requiresCredentials:true}
] as const;

@Injectable()
export class MarketplacePluginsService {
 constructor(private readonly prisma:PrismaService) {}
 catalog(){return [...CATALOG, ...ECOSYSTEM_PLUGINS].map(p=>({...p,surfaces:PLUGIN_SURFACES[p.slug]??['ADMIN']}));}

 async storefrontRegistry(){
  const rows=await this.prisma.marketplacePlugin.findMany({
   where:{status:MarketplacePluginStatus.ENABLED},
   select:{slug:true,version:true}
  });
  const definitions=[...CATALOG,...ECOSYSTEM_PLUGINS];
  const plugins=rows.flatMap(row=>{
   const definition=definitions.find(item=>item.slug===row.slug);
   const surfaces=PLUGIN_SURFACES[row.slug]??['ADMIN'];
   if(!definition||!surfaces.includes('STOREFRONT'))return [];
   return [{slug:row.slug,name:definition.name,version:row.version,surfaces,implementationStatus:'implementationStatus' in definition?definition.implementationStatus:'AVAILABLE'}];
  });
  return {plugins,generatedAt:new Date().toISOString()};
 }
 async submitDeveloperPlugin(input:{manifest:unknown;developerName:string;developerEmail:string;organization?:string;repositoryUrl?:string;adapterNotes:string},actorId:string){
  if(!input||typeof input!=='object') throw new BadRequestException('Submission payload is required.');
  const validation=validateNexaPluginManifest(input.manifest);
  if(!validation.valid||!validation.manifest) throw new BadRequestException({message:'Plugin manifest validation failed.',errors:validation.errors});
  const manifest=validation.manifest;
  if(manifest.kind!=='EXTERNAL') throw new BadRequestException('Developer submissions must declare kind EXTERNAL.');
  const developerName=String(input.developerName??'').trim();
  const developerEmail=String(input.developerEmail??'').trim().toLowerCase();
  const adapterNotes=String(input.adapterNotes??'').trim();
  if(developerName.length<2||developerName.length>120) throw new BadRequestException('Developer name must contain 2–120 characters.');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(developerEmail)||developerEmail.length>254) throw new BadRequestException('A valid developer email is required.');
  if(adapterNotes.length<20||adapterNotes.length>4000) throw new BadRequestException('Adapter implementation notes must contain 20–4000 characters.');
  const repositoryUrl=input.repositoryUrl?String(input.repositoryUrl).trim():null;
  if(repositoryUrl&&(!/^https:\/\//i.test(repositoryUrl)||repositoryUrl.length>500)) throw new BadRequestException('Repository URL must be an HTTPS URL.');
  const duplicate=await this.prisma.marketplacePluginSubmission.findFirst({where:{pluginSlug:manifest.id,manifestVersion:manifest.version}});
  if(duplicate) throw new ConflictException('A submission for this plugin ID and version already exists.');
  return this.prisma.marketplacePluginSubmission.create({data:{
   pluginSlug:manifest.id,pluginName:manifest.name,manifestVersion:manifest.version,manifest:manifest as any,
   developerName,developerEmail,organization:input.organization?String(input.organization).trim().slice(0,160):null,
   repositoryUrl,adapterNotes,submittedById:actorId
  }});
 }
 async developerSubmissions(status?:string){
  if(status&&!Object.values(MarketplacePluginSubmissionStatus).includes(status as any)) throw new BadRequestException('Unknown submission status.');
  return this.prisma.marketplacePluginSubmission.findMany({where:status?{status:status as any}:undefined,orderBy:{submittedAt:'desc'},take:100});
 }
 async reviewDeveloperSubmission(id:string,input:{status:string;reviewNote?:string;adapterReference?:string},reviewerId:string){
  const row=await this.prisma.marketplacePluginSubmission.findUnique({where:{id}});
  if(!row) throw new NotFoundException('Plugin submission not found.');
  const allowed=[MarketplacePluginSubmissionStatus.UNDER_REVIEW,MarketplacePluginSubmissionStatus.NEEDS_CHANGES,MarketplacePluginSubmissionStatus.APPROVED,MarketplacePluginSubmissionStatus.REJECTED];
  if(!allowed.includes(input.status as any)) throw new BadRequestException('Review status must be UNDER_REVIEW, NEEDS_CHANGES, APPROVED or REJECTED.');
  const note=input.reviewNote?String(input.reviewNote).trim().slice(0,2000):null;
  const adapterReference=input.adapterReference?String(input.adapterReference).trim():null;
  if(input.status===MarketplacePluginSubmissionStatus.APPROVED){
   const registered=adapterReference?getRegisteredPluginAdapterByReference(adapterReference):undefined;
   if(!registered||registered.pluginSlug!==row.pluginSlug) throw new BadRequestException('Approval requires a deployed, code-registered adapter reference for this exact plugin. A formatted identifier alone is not sufficient.');
  }
  return this.prisma.marketplacePluginSubmission.update({where:{id},data:{
   status:input.status as any,reviewNote:note,adapterReference:input.status===MarketplacePluginSubmissionStatus.APPROVED?adapterReference:null,
   reviewedById:reviewerId,reviewedAt:new Date()
  }});
 }
 async list(){
  const rows=await this.prisma.marketplacePlugin.findMany({orderBy:[{category:'asc'},{name:'asc'}]});
  const bySlug=new Map(rows.map(r=>[r.slug,r]));
  return [...CATALOG, ...ECOSYSTEM_PLUGINS].map(p=>({...p,surfaces:PLUGIN_SURFACES[p.slug]??['ADMIN'],installation:bySlug.has(p.slug)?this.publicRecord(bySlug.get(p.slug)!):null}));
 }
 async install(slug:string){
  const def=[...CATALOG, ...ECOSYSTEM_PLUGINS].find(p=>p.slug===slug); if(!def) throw new NotFoundException('Plugin is not in the approved catalogue.');
  const old=await this.prisma.marketplacePlugin.findUnique({where:{slug}});
  if(old && old.status!==MarketplacePluginStatus.AVAILABLE) throw new ConflictException('Plugin is already installed.');
  const data={name:def.name,description:def.description,version:'1.0.0',kind:def.kind,category:def.category,provider:'provider' in def?def.provider:null,manifest:{capabilities:def.capabilities,configFields:def.configFields,adapterReady:def.adapterReady,requiresCredentials:def.requiresCredentials,actions:'actions' in def?def.actions:[],surfaces:PLUGIN_SURFACES[def.slug]??['ADMIN'],implementationStatus:'implementationStatus' in def?def.implementationStatus:(def.adapterReady?'AVAILABLE':'PLANNED')} as any,status:MarketplacePluginStatus.INSTALLED,installedAt:new Date(),lastHealthStatus:'not_checked'};
  const row=old?await this.prisma.marketplacePlugin.update({where:{slug},data}):await this.prisma.marketplacePlugin.create({data:{slug,...data}});
  return this.publicRecord(row);
 }
 async configure(slug:string,config:Record<string,unknown>){
  const row=await this.prisma.marketplacePlugin.findUnique({where:{slug}}); if(!row) throw new NotFoundException('Install the plugin before configuring it.');
  if(!config || typeof config!=='object' || Array.isArray(config)) throw new BadRequestException('Configuration must be an object.');
  const allowed=(row.manifest as any)?.configFields??[];
  const unknown=Object.keys(config).filter(k=>!allowed.includes(k)); if(unknown.length) throw new BadRequestException('Unsupported configuration field(s): '+unknown.join(', '));
  const ciphertext=this.encrypt(JSON.stringify(config));
  return this.publicRecord(await this.prisma.marketplacePlugin.update({where:{slug},data:{configCiphertext:ciphertext,lastError:null}}));
 }
 async setEnabled(slug:string,enabled:boolean){
  let row=await this.prisma.marketplacePlugin.findUnique({where:{slug}});
  // Heal legacy/catalogue state drift: the Admin UI can expose an installed action
  // while an older or partially migrated database has no matching installation row.
  // Recreate only from the server-owned catalogue; never accept a client manifest.
  if(!row){
   const def=[...CATALOG,...ECOSYSTEM_PLUGINS].find(p=>p.slug===slug);
   if(!def) throw new NotFoundException('Plugin is not in the approved catalogue.');
   if(enabled&&!def.adapterReady) throw new BadRequestException('This connector is catalogued but its runtime adapter is not implemented and verified yet.');
   const data={name:def.name,description:def.description,version:'1.0.0',kind:def.kind,category:def.category,provider:'provider' in def?def.provider:null,manifest:{capabilities:def.capabilities,configFields:def.configFields,adapterReady:def.adapterReady,requiresCredentials:def.requiresCredentials,actions:'actions' in def?def.actions:[],surfaces:PLUGIN_SURFACES[def.slug]??['ADMIN'],implementationStatus:'implementationStatus' in def?def.implementationStatus:(def.adapterReady?'AVAILABLE':'PLANNED')} as any,status:MarketplacePluginStatus.INSTALLED};
   row=await this.prisma.marketplacePlugin.upsert({where:{slug},create:{slug,...data},update:{}});
  }
  const manifest=row.manifest as any;
  if(enabled&&!manifest.adapterReady) throw new BadRequestException('This connector is catalogued but its runtime adapter is not implemented and verified yet.');
  if(enabled&&manifest.requiresCredentials&&!row.configCiphertext) throw new BadRequestException('Configure credentials before enabling this plugin.');
  return this.publicRecord(await this.prisma.marketplacePlugin.update({where:{slug},data:{status:enabled?MarketplacePluginStatus.ENABLED:MarketplacePluginStatus.DISABLED,enabledAt:enabled?new Date():null,lastHealthStatus:enabled?'ready':'disabled',lastHealthAt:new Date()}}));
 }

 async runtimeConfig(slug:string):Promise<Record<string,unknown>>{
  const row=await this.prisma.marketplacePlugin.findUnique({where:{slug}});
  if(!row) throw new NotFoundException('Plugin is not installed.');
  if(!row.configCiphertext) return {};
  const key=process.env.PLUGIN_CONFIG_ENCRYPTION_KEY;
  if(!key||!/^[a-f0-9]{64}$/i.test(key)) throw new BadRequestException('Plugin configuration vault is not configured correctly.');
  const [ivHex,tagHex,dataHex]=row.configCiphertext.split(':');
  if(!ivHex||!tagHex||!dataHex) throw new BadRequestException('Stored plugin configuration is unreadable.');
  try{
   const decipher=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),Buffer.from(ivHex,'hex'));
   decipher.setAuthTag(Buffer.from(tagHex,'hex'));
   const plain=Buffer.concat([decipher.update(Buffer.from(dataHex,'hex')),decipher.final()]).toString('utf8');
   const parsed=JSON.parse(plain);
   if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)) throw new Error('Invalid configuration payload');
   return parsed as Record<string,unknown>;
  }catch{
   throw new BadRequestException('Plugin configuration could not be decrypted. Verify the plugin vault key before saving new settings.');
  }
 }
 async uninstall(slug:string){
  const row=await this.prisma.marketplacePlugin.findUnique({where:{slug}}); if(!row) throw new NotFoundException('Plugin is not installed.');
  await this.prisma.marketplacePlugin.delete({where:{slug}}); return {slug,uninstalled:true};
 }
 private publicRecord(row:any){return {id:row.id,slug:row.slug,name:row.name,description:row.description,version:row.version,kind:row.kind,category:row.category,provider:row.provider,status:row.status,manifest:row.manifest,hasConfiguration:!!row.configCiphertext,installedAt:row.installedAt,enabledAt:row.enabledAt,lastHealthStatus:row.lastHealthStatus,lastHealthAt:row.lastHealthAt,lastError:row.lastError};}
 private encrypt(value:string){
  const key=process.env.PLUGIN_CONFIG_ENCRYPTION_KEY;
  if(!key||!/^[a-f0-9]{64}$/i.test(key)) throw new BadRequestException('Plugin vault is not configured. Set PLUGIN_CONFIG_ENCRYPTION_KEY to 32 random bytes encoded as 64 hexadecimal characters.');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);
  const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return [iv.toString('hex'),cipher.getAuthTag().toString('hex'),data.toString('hex')].join(':');
 }
}
