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
    const response = await fetch('https://api.printful.com/' + path, {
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
    // Validate using the store-products scope so single-store private tokens work
    // without requiring the separate account-level stores_list permission.
    const products = await this.request<Array<unknown>>('store/products?offset=0&limit=1&status=all', token, storeId);
    return {
      ready: true,
      provider: 'Printful',
      storeProductsEndpointAvailable: true,
      sampleCount: Array.isArray(products) ? products.length : 0,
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

  async storeProducts(token: string, storeId?: string, query = '', offset = 0) {
    const safeOffset = Number.isInteger(Number(offset)) ? Math.max(0, Math.min(100000, Number(offset))) : 0;
    const params = new URLSearchParams({ offset: String(safeOffset), limit: '100', status: 'all' });
    const rows = await this.request<Array<any>>('store/products?' + params.toString(), token, storeId);
    const term = String(query ?? '').trim().toLocaleLowerCase().slice(0, 100);
    const products = (Array.isArray(rows) ? rows : []).filter(row =>
      !term || [row.name, row.external_id].some(value => String(value ?? '').toLocaleLowerCase().includes(term)),
    );
    return {
      provider: 'Printful',
      offset: safeOffset,
      total: products.length,
      products: products.slice(0, 100).map(row => ({
        id: row.id,
        externalId: row.external_id ?? null,
        name: row.name ?? null,
        variants: Number(row.variants ?? 0),
        synced: Number(row.synced ?? 0),
        thumbnail: row.thumbnail_url ?? null,
        ignored: Boolean(row.is_ignored),
      })),
    };
  }

  async storeProduct(token: string, productId: unknown, storeId?: string) {
    const id = Number(productId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new BadRequestException('productId must be a positive integer.');
    const row = await this.request<any>('store/products/' + id, token, storeId);
    const product = row?.sync_product ?? row;
    const variants = Array.isArray(row?.sync_variants) ? row.sync_variants : [];
    return {
      provider: 'Printful',
      product: {
        id: product?.id ?? id,
        externalId: product?.external_id ?? null,
        name: product?.name ?? null,
        thumbnail: product?.thumbnail_url ?? product?.thumbnail ?? null,
        variants: variants.slice(0, 100).map((variant: any) => ({
          id: variant.id ?? null,
          externalId: variant.external_id ?? null,
          name: variant.name ?? null,
          sku: variant.sku ?? null,
          retailPrice: variant.retail_price ?? null,
          currency: variant.currency ?? null,
          productId: variant.product?.product_id ?? null,
          variantId: variant.product?.variant_id ?? variant.variant_id ?? null,
          availability: variant.availability_status ?? null,
          files: Array.isArray(variant.files) ? variant.files.slice(0, 20) : [],
        })),
      },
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
