import { BadGatewayException, BadRequestException, Injectable, InternalServerErrorException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

const RENDER_SERVICES = [
  { id: 'srv-dcii1nuk1f9s73b3hb10', name: 'NexaMarket API', kind: 'API' },
  { id: 'srv-dcjdpo2fngtc73deokcg', name: 'NexaMarket Admin Console', kind: 'Admin' },
  { id: 'srv-dcij21ou01pc73d2gic0', name: 'NexaMarket Storefront', kind: 'Web' },
  { id: 'srv-dcnevmsipgvc73cao4gg', name: 'NexaMail', kind: 'Email' },
] as const;

@Injectable()
export class RenderEnvironmentService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private key(): Buffer {
    const raw = this.config.get<string>('ADMIN_MFA_ENCRYPTION_KEY') || '';
    const value = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
    if (value.length !== 32) throw new InternalServerErrorException('Secure integration storage is not configured.');
    return value;
  }

  private encrypt(value: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
  }

  private decrypt(value: string): string {
    try {
      const [iv, tag, data] = value.split('.');
      const decipher = createDecipheriv('aes-256-gcm', this.key(), Buffer.from(iv, 'base64url'));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
    } catch { throw new InternalServerErrorException('The Render connection could not be decrypted.'); }
  }

  private async storedToken(): Promise<string> {
    const rows = await this.prisma.$queryRaw<Array<{ token_ciphertext: string }>>`SELECT token_ciphertext FROM admin_render_integrations WHERE id = 'render'`;
    if (!rows[0]) throw new UnauthorizedException('Connect Render before managing environment variables.');
    return this.decrypt(rows[0].token_ciphertext);
  }

  private async render(path: string, init: RequestInit = {}) {
    const token = await this.storedToken();
    const response = await fetch('https://api.render.com/v1' + path, {
      ...init,
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers || {}) },
      signal: AbortSignal.timeout(15000),
    });
    const body = await response.text();
    if (!response.ok) {
      const message = response.status === 401 || response.status === 403 ? 'Render rejected the API key or its permissions.' : 'Render could not complete the request (' + response.status + ').';
      throw new BadGatewayException(message);
    }
    return body ? JSON.parse(body) : {};
  }

  async status() {
    const rows = await this.prisma.$queryRaw<Array<{ updated_at: Date }>>`SELECT updated_at FROM admin_render_integrations WHERE id = 'render'`;
    return { connected: !!rows[0], connectedAt: rows[0]?.updated_at ?? null, services: RENDER_SERVICES };
  }

  async connect(token: string, adminId: string) {
    const clean = String(token || '').trim();
    if (clean.length < 20 || clean.length > 500) throw new BadRequestException('Enter a valid Render API key.');
    const response = await fetch('https://api.render.com/v1/services?limit=1', {
      headers: { Authorization: 'Bearer ' + clean, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      if (response.status === 401) throw new BadRequestException('Render rejected this API key (401). Create a new, active API key and try again.');
      if (response.status === 403) throw new BadRequestException('Render denied access (403). Create the key in the NexaMarket workspace and grant Services: Read permission.');
      throw new BadRequestException('Render API key validation failed (' + response.status + '). Check the key and workspace, then try again.');
    }
    await this.prisma.$executeRaw`INSERT INTO admin_render_integrations (id, token_ciphertext, updated_by_id, updated_at) VALUES ('render', ${this.encrypt(clean)}, ${adminId}, NOW()) ON CONFLICT (id) DO UPDATE SET token_ciphertext = EXCLUDED.token_ciphertext, updated_by_id = EXCLUDED.updated_by_id, updated_at = NOW()`;
    await this.audit(adminId, 'RENDER_API_KEY_CONNECTED', null, null);
    return { connected: true, message: 'Render connection secured.' };
  }

  async disconnect(adminId: string) {
    await this.prisma.$executeRaw`DELETE FROM admin_render_integrations WHERE id = 'render'`;
    await this.audit(adminId, 'RENDER_API_KEY_DISCONNECTED', null, null);
    return { connected: false };
  }

  private service(serviceId: string) {
    const service = RENDER_SERVICES.find(item => item.id === serviceId);
    if (!service) throw new NotFoundException('This Render service is not available in the NexaMarket manager.');
    return service;
  }

  async listServices() {
    await this.storedToken();
    const results = await Promise.all(RENDER_SERVICES.map(async service => {
      try {
        const rows = await this.render('/services/' + service.id + '/env-vars?limit=100');
        const list = Array.isArray(rows) ? rows : [];
        return { ...service, variables: list.map((row: any) => row?.envVar?.key || row?.key).filter((key: unknown) => typeof key === 'string') };
      } catch (error) {
        return { ...service, variables: [], error: error instanceof Error ? error.message : 'Unable to load variable names.' };
      }
    }));
    return { services: results };
  }

  async setVariable(serviceId: string, key: string, value: string, adminId: string, deploy: boolean) {
    const service = this.service(serviceId);
    const variable = String(key || '').trim();
    if (!/^[A-Z][A-Z0-9_]{1,99}$/.test(variable) || variable === 'RENDER_API_KEY') throw new BadRequestException('Use a valid uppercase environment variable name.');
    if (typeof value !== 'string' || !value.length || value.length > 10000) throw new BadRequestException('Enter a value between 1 and 10,000 characters.');
    await this.render('/services/' + serviceId + '/env-vars/' + encodeURIComponent(variable), { method: 'PUT', body: JSON.stringify({ value }) });
    await this.audit(adminId, 'RENDER_ENV_VAR_UPDATED', serviceId, variable);
    if (deploy) await this.deploy(serviceId, adminId, false);
    return { updated: true, deployed: deploy, service: service.name, key: variable };
  }

  async deleteVariable(serviceId: string, key: string, adminId: string) {
    this.service(serviceId);
    const variable = String(key || '').trim();
    if (!/^[A-Z][A-Z0-9_]{1,99}$/.test(variable)) throw new BadRequestException('Invalid environment variable name.');
    await this.render('/services/' + serviceId + '/env-vars/' + encodeURIComponent(variable), { method: 'DELETE' });
    await this.audit(adminId, 'RENDER_ENV_VAR_DELETED', serviceId, variable);
    return { deleted: true, key: variable };
  }

  async deploy(serviceId: string, adminId: string, record = true) {
    const service = this.service(serviceId);
    const result = await this.render('/services/' + serviceId + '/deploys', { method: 'POST', body: JSON.stringify({ clearCache: 'do_not_clear' }) });
    if (record) await this.audit(adminId, 'RENDER_SERVICE_DEPLOY_TRIGGERED', serviceId, null);
    return { triggered: true, service: service.name, deploy: result };
  }

  private async audit(adminId: string, action: string, serviceId: string | null, key: string | null) {
    await this.prisma.$executeRaw`INSERT INTO admin_render_environment_audit (admin_id, action, service_id, variable_key, created_at) VALUES (${adminId}, ${action}, ${serviceId}, ${key}, NOW())`;
  }
}
