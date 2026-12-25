import { BadGatewayException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
@Injectable()
export class NexaMailAdminService {
 constructor(private readonly config: ConfigService) {}
 private settings() { const base=(this.config.get<string>('NEXAMAIL_API_URL')||'').replace(/\/$/,''); const key=this.config.get<string>('NEXAMAIL_ADMIN_KEY')||''; if(!base||!key||!base.startsWith('https://')) throw new ServiceUnavailableException('NexaMail administration is not connected. Configure its HTTPS URL and admin key in the secured service environment.'); return {base,key}; }
 private async request(path:string,method='GET') { const {base,key}=this.settings(); try { const response=await fetch(base+path,{method,headers:{Authorization:'Bearer '+key,Accept:'application/json'},signal:AbortSignal.timeout(10000),cache:'no-store'}); const data=await response.json().catch(()=>({})); if(!response.ok) throw new BadGatewayException('NexaMail returned an unsuccessful response.'); return data; } catch(error) { if(error instanceof BadGatewayException) throw error; throw new BadGatewayException('NexaMail could not be reached securely.'); } }
 overview() { return this.request('/admin?limit=50&offset=0'); }
 async health() { const data=await this.request('/admin/health'); return {service:'nexamail',...data,adminConnected:true}; }
 retry(id:string) { if(!/^[0-9a-f-]{36}$/i.test(id)) throw new BadGatewayException('Invalid NexaMail message identifier.'); return this.request('/admin/messages/'+id+'/retry','POST'); }
}
