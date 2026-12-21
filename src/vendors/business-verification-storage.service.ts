import { Injectable, ServiceUnavailableException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';

const BUCKET = 'vendor-business-documents';
const MAX_BYTES = 5 * 1024 * 1024;

@Injectable()
export class BusinessVerificationStorageService {
  constructor(private readonly config: ConfigService) {}

  private configuration() {
    const base = this.config.get<string>('SUPABASE_URL')?.replace(/\/$/, '');
    const key = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    if (!base || !key) {
      throw new ServiceUnavailableException('Private business-document storage is not configured yet.');
    }
    return { base, key };
  }

  async upload(vendorId: string, file: { buffer: Buffer; mimetype: string; size: number }) {
    if (!file?.buffer || file.size < 1 || file.size > MAX_BYTES) {
      throw new BadRequestException('Choose a business document no larger than 5 MB.');
    }
    const signatures: Record<string, { extension: string; valid: (buffer: Buffer) => boolean }> = {
      'application/pdf': { extension: 'pdf', valid: b => b.subarray(0, 5).toString() === '%PDF-' },
      'image/png': { extension: 'png', valid: b => b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) },
      'image/jpeg': { extension: 'jpg', valid: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
    };
    const signature = signatures[file.mimetype];
    if (!signature || !signature.valid(file.buffer)) {
      throw new BadRequestException('Only genuine PDF, JPEG or PNG business documents are accepted.');
    }

    const { base, key } = this.configuration();
    const path = `${vendorId}/${randomUUID()}.${signature.extension}`;
    const body = new Uint8Array(file.buffer.byteLength);
    body.set(file.buffer);
    const response = await fetch(`${base}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        apikey: key,
        'Content-Type': file.mimetype,
        'x-upsert': 'false',
      },
      body: body.buffer,
    }).catch(() => null);
    if (!response?.ok) {
      throw new ServiceUnavailableException('The private document could not be stored. Please try again.');
    }
    return { path, bucket: BUCKET };
  }

  async exists(path: string) {
    const { base, key } = this.configuration();
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    const response = await fetch(`${base}/storage/v1/object/info/${BUCKET}/${encoded}`, {
      headers: { Authorization: `Bearer ${key}`, apikey: key },
    }).catch(() => null);
    if (!response) throw new ServiceUnavailableException('Private document storage could not be reached.');
    return response.ok;
  }

  async signedDownloadUrl(path: string) {
    const { base, key } = this.configuration();
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    const response = await fetch(`${base}/storage/v1/object/sign/${BUCKET}/${encoded}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 300 }),
    }).catch(() => null);
    if (!response?.ok) {
      throw new ServiceUnavailableException('The private business document is temporarily unavailable.');
    }
    const data = await response.json() as { signedURL?: string; signedUrl?: string; url?: string };
    const signed = data.signedURL || data.signedUrl || data.url;
    if (!signed) throw new ServiceUnavailableException('A secure document link could not be created.');
    return signed.startsWith('http') ? signed : `${base}/storage/v1${signed.startsWith('/') ? '' : '/'}${signed}`;
  }
}
