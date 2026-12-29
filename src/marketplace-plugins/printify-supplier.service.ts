import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';

type PrintifyEnvelope<T> = { data?: T[]; current_page?: number; last_page?: number; total?: number; per_page?: number };
@Injectable()
export class PrintifySupplierService {
  private async request<T>(path:string, token:string):Promise<T>{
    const response=await fetch('https://api.printify.com/v1/'+path.replace(/^\//,''),{
      headers:{accept:'application/json',Authorization:'Bearer '+token,'User-Agent':'NexaMarket/1.0'},
      signal:AbortSignal.timeout(15000),
    });
    if(response.status===401||response.status===403) throw new BadRequestException('Printify rejected the token or the token is missing the required API scope.');
    if(response.status===429) throw new ServiceUnavailableException('Printify rate limit reached. Wait before retrying.');
    if(!response.ok) throw new ServiceUnavailableException('Printify API request failed with HTTP '+response.status+'.');
    return response.json() as Promise<T>;
  }

  async health(token:string){
    const shops=await this.request<Array<{id:number;title:string;sales_channel:string}>>('shops.json',token);
    return {ready:true,provider:'Printify',shopCount:Array.isArray(shops)?shops.length:0,checkedAt:new Date().toISOString()};
  }

  async shops(token:string){
    const shops=await this.request<Array<{id:number;title:string;sales_channel:string}>>('shops.json',token);
    return {provider:'Printify',shops:(Array.isArray(shops)?shops:[]).map(s=>({id:s.id,title:s.title,salesChannel:s.sales_channel}))};
  }

  async blueprints(token:string, query:string, page:number){
    const safePage=Math.max(1,Math.min(1000,Math.floor(Number(page)||1)));
    const payload=await this.request<PrintifyEnvelope<any>|any[]>('catalog/blueprints.json?page='+safePage+'&limit=30',token);
    const rows=Array.isArray(payload)?payload:Array.isArray(payload?.data)?payload.data:[];
    const term=String(query||'').trim().toLocaleLowerCase().slice(0,100);
    const filtered=term?rows.filter((p:any)=>[p.title,p.brand,p.model,p.description].some(v=>String(v||'').toLocaleLowerCase().includes(term))):rows;
    return {
      provider:'Printify',page:safePage,total:typeof payload==='object'&&!Array.isArray(payload)?payload.total??filtered.length:filtered.length,
      lastPage:typeof payload==='object'&&!Array.isArray(payload)?payload.last_page??null:null,
      blueprints:filtered.slice(0,30).map((p:any)=>({id:p.id,title:p.title,brand:p.brand,model:p.model,description:p.description,images:Array.isArray(p.images)?p.images.slice(0,8):[]})),
    };
  }

  async providers(token:string, blueprintId:unknown){
    const id=this.safeId(blueprintId,'blueprintId');
    const rows=await this.request<any[]>('catalog/blueprints/'+id+'/print_providers.json',token);
    return {provider:'Printify',blueprintId:id,printProviders:(Array.isArray(rows)?rows:[]).map(p=>({id:p.id,title:p.title,decorationMethods:p.decoration_methods,productionTime:p.production_time}))};
  }

  async variants(token:string, blueprintId:unknown, providerId:unknown){
    const blueprint=this.safeId(blueprintId,'blueprintId'),provider=this.safeId(providerId,'providerId');
    const rows=await this.request<any[]>('catalog/blueprints/'+blueprint+'/print_providers/'+provider+'/variants.json',token);
    return {provider:'Printify',blueprintId:blueprint,printProviderId:provider,variants:(Array.isArray(rows)?rows:[]).map(v=>({id:v.id,title:v.title,options:v.options,decorationMethods:v.decoration_methods,isAvailable:v.is_available??null}))};
  }

  private safeId(value:unknown,label:string){
    const id=Number(value);
    if(!Number.isSafeInteger(id)||id<=0) throw new BadRequestException(label+' must be a positive integer.');
    return id;
  }
}
