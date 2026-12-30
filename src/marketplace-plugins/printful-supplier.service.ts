import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';

type PrintfulEnvelope<T> = { code?: number; result?: T; error?: { message?: string }; paging?: { total?: number; offset?: number; limit?: number } };

@Injectable()
export class PrintfulSupplierService {
  private async request<T>(path: string, token: string, storeId?: string): Promise<T> {
    const headers: Record<string, string> = {
      accept: 'application/json',
      Authorization: 'Bearer ' + token,
      'User-Agent': 'NexaMarket/1.0',
    };
    if (storeId) headers['X-PF-Store-Id'] = storeId;
    const response = await fetch('https://api.printful.com/' + path.replace(/^\\//, ''), {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 401 || response.status === 403) {
      throw new BadRequestException('Printful rejected the token or it does not have the required read scopes.');
    }
    if (response.status === 429) {
      throw new ServiceUnavailableException('Printful rate limit reached. Retry after the provider reset window.');
    }
    if (!response.ok) throw new ServiceUnavailableException('Printful API request failed with HTTP ' + response.status + '.');
    const payload = await response.json() as PrintfulEnvelope<T>;
    if (payload.code && payload.code >= 400) throw new ServiceUnavailableException('Printful API returned an unsuccessful response.');
    return payload.result as T;
  }

  async health(token: string, storeId?: string) {
    const stores = await this.request<Array<{ id: number; type?: string; name?: string }>>('stores', token, storeId);
    return {
      ready: true,
      provider: 'Printful',
      storeCount: Array.isArray(stores) ? stores.length : 0,
      checkedAt: new Date().toISOString(),
    };
  }

  async stores(token: string) {
    const rows = await this.request<Array<{ id: number; type?: string; name?: string }>>('stores', token);
    return {
      provider: 'Printful',
      stores: (Array.isArray(rows) ? rows : []).map(row => ({ id: row.id, type: row.type ?? null, name: row.name ?? null })),
    };
  }

  async products(token: string, query: string, categoryId?: string) {
    const params = new URLSearchParams();
    if (categoryId) params.set('category_id', categoryId);
    const suffix = params.toString() ? '?' + params.toString() : '';
    const rows = await this.request<Array<any>>('products' + suffix, token);
    const term = String(query ?? '').trim().toLocaleLowerCase().slice(0, 100);
    const filtered = (Array.isArray(rows) ? rows : []).filter(row =>
      !term || [row.title, row.type_name, row.brand].some(value => String(value ?? '').toLocaleLowerCase().includes(term)),
    );
    return {
      provider: 'Printful',
      total: filtered.length,
      products: filtered.slice(0, 50).map(row => ({
        id: row.id,
        title: row.title,
        typeName: row.type_name ?? null,
        brand: row.brand ?? null,
        model: row.model ?? null,
        image: row.image ?? null,
        variantCount: Array.isArray(row.variants) ? row.variants.length : null,
      })),
    };
  }

  async product(token: string, productId: unknown) {
    const id = Number(productId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new BadRequestException('productId must be a positive integer.');
    const row = await this.request<any>('products/' + id, token);
    return {
      provider: 'Printful',
      product: {
        id: row.id,
        title: row.title,
        typeName: row.type_name ?? null,
        brand: row.brand ?? null,
        model: row.model ?? null,
        image: row.image ?? null,
        files: Array.isArray(row.files) ? row.files : [],
        options: Array.isArray(row.options) ? row.options : [],
        variants: Array.isArray(row.variants) ? row.variants.slice(0, 100) : [],
      },
    };
  }
}
