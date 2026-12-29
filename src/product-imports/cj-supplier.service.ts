import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ProductImportStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type CjEnvelope<T> = { code?: number; success?: boolean; result?: boolean; message?: string; data?: T; requestId?: string };
type CjToken = { accessToken: string; refreshToken: string; accessTokenExpiryDate?: string; refreshTokenExpiryDate?: string };
type CjProduct = { id?: string; nameEn?: string; sku?: string; bigImage?: string; sellPrice?: string | number; nowPrice?: string | number; warehouseInventoryNum?: number; description?: string; categoryName?: string; threeCategoryName?: string };

@Injectable()
export class CjSupplierService {
  private token?: CjToken;
  private tokenExpiresAt = 0;
  private tokenPromise?: Promise<CjToken>;

  constructor(private readonly prisma: PrismaService) {}

  status() {
    return {
      provider: 'CJdropshipping',
      configured: Boolean(process.env.CJ_API_KEY),
      exchangeRateConfigured: Number.isFinite(Number(process.env.CJ_USD_NGN_RATE)) && Number(process.env.CJ_USD_NGN_RATE) > 0,
      mode: 'live-api',
      credentialSource: 'Render environment variables',
    };
  }

  private isSuccessful(payload: CjEnvelope<unknown>): boolean {
    // CJ documents success as HTTP 200 and code 200, code 0, or no code field.
    return payload.code === undefined || payload.code === 200 || payload.code === 0;
  }

  private async requestToken(endpoint: 'getAccessToken' | 'refreshAccessToken', body: Record<string, string>): Promise<CjToken> {
    const response = await fetch(`https://developers.cjdropshipping.com/api2.0/v1/authentication/${endpoint}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new ServiceUnavailableException(`CJ authentication failed with HTTP ${response.status}.`);
    const payload = await response.json() as CjEnvelope<CjToken>;
    if (!this.isSuccessful(payload) || payload.success === false || payload.result === false || !payload.data?.accessToken) {
      throw new ServiceUnavailableException(payload.message || 'CJ rejected the API credentials.');
    }
    return payload.data;
  }

  private async getToken(forceRefresh = false): Promise<CjToken> {
    const apiKey = process.env.CJ_API_KEY?.trim();
    if (!apiKey) throw new ServiceUnavailableException('CJ API is not configured. Add CJ_API_KEY to the NexaMarket API service environment.');
    if (!forceRefresh && this.token && this.tokenExpiresAt > Date.now() + 120000) return this.token;
    if (this.tokenPromise) return this.tokenPromise;

    this.tokenPromise = (async () => {
      let next: CjToken;
      if (this.token?.refreshToken && (forceRefresh || this.tokenExpiresAt <= Date.now() + 120000)) {
        try {
          next = await this.requestToken('refreshAccessToken', { refreshToken: this.token.refreshToken });
        } catch {
          // An expired/invalid refresh token is recovered by exchanging the API key again.
          next = await this.requestToken('getAccessToken', { apiKey });
        }
      } else {
        next = await this.requestToken('getAccessToken', { apiKey });
      }
      this.token = next;
      const expiry = Date.parse(next.accessTokenExpiryDate || '');
      this.tokenExpiresAt = Number.isFinite(expiry) && expiry > Date.now() ? expiry : Date.now() + 170 * 86400000;
      return next;
    })();

    try {
      return await this.tokenPromise;
    } finally {
      this.tokenPromise = undefined;
    }
  }

  private async cjGet<T>(path: string, params: Record<string, string>): Promise<T> {
    const makeRequest = async (token: CjToken) => {
      const url = new URL(`https://developers.cjdropshipping.com/api2.0/v1/${path}`);
      for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
      const response = await fetch(url, {
        headers: { 'CJ-Access-Token': token.accessToken, accept: 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new ServiceUnavailableException(`CJ API returned HTTP ${response.status}.`);
      return await response.json() as CjEnvelope<T>;
    };

    let token = await this.getToken();
    let payload = await makeRequest(token);
    if (payload.code === 1600001) {
      token = await this.getToken(true);
      payload = await makeRequest(token);
    }
    if (!this.isSuccessful(payload) || payload.success === false || payload.result === false) {
      throw new BadRequestException(payload.message || `CJ API request failed (code ${payload.code ?? 'unknown'}).`);
    }
    return payload.data as T;
  }

  async search(query: string, page = 1, countryCode = 'CN') {
    const keyword = String(query || '').trim().slice(0, 200);
    if (!keyword) throw new BadRequestException('Enter a product keyword to search CJ.');
    const safePage = Math.max(1, Math.min(1000, Math.floor(Number(page) || 1)));
    const data = await this.cjGet<any>('product/listV2', {
      keyWord: keyword,
      page: String(safePage),
      size: '30',
      countryCode: String(countryCode || 'CN').slice(0, 2).toUpperCase(),
      features: 'enable_description,enable_category',
    });
    const groups = Array.isArray(data?.content) ? data.content : [];
    const products: CjProduct[] = groups.flatMap((group: any) => Array.isArray(group?.productList) ? group.productList : []);
    return {
      provider: 'CJdropshipping',
      page: safePage,
      totalRecords: data?.totalRecords ?? products.length,
      products: products.map(p => ({
        providerProductId: p.id,
        sku: p.sku,
        name: p.nameEn,
        image: p.bigImage,
        priceUsd: Number(p.nowPrice || p.sellPrice),
        stock: Number(p.warehouseInventoryNum || 0),
        category: p.threeCategoryName || p.categoryName || null,
        description: p.description || null,
      })).filter(p => p.providerProductId && p.name && Number.isFinite(p.priceUsd) && p.priceUsd > 0),
    };
  }

  async stageProduct(sourceId: string, pid: string) {
    if (!/^[a-zA-Z0-9-]{6,200}$/.test(pid)) throw new BadRequestException('Invalid CJ product ID.');
    const source = await this.prisma.productImportSource.findFirst({ where: { id: sourceId, isActive: true } });
    if (!source) throw new BadRequestException('Select an active supplier source assigned to an approved seller.');
    const rate = Number(process.env.CJ_USD_NGN_RATE);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100000) {
      throw new ServiceUnavailableException('Set CJ_USD_NGN_RATE to the current USD-to-NGN conversion rate before importing products.');
    }

    const detail = await this.cjGet<any>('product/query', { pid, countryCode: 'CN' });
    const images = [detail?.bigImage, ...(Array.isArray(detail?.productImageSet) ? detail.productImageSet : [])]
      .filter((url: unknown): url is string => typeof url === 'string' && /^https:\/\//i.test(url))
      .filter((url: string, index: number, all: string[]) => all.indexOf(url) === index)
      .slice(0, 10);
    if (images.length < 3) {
      throw new BadRequestException('CJ returned fewer than three product images. This item cannot enter the NexaMarket review queue yet.');
    }

    const sourcePrice = Number(detail?.sellPrice);
    if (!Number.isFinite(sourcePrice) || sourcePrice <= 0) throw new BadRequestException('CJ did not return a valid USD product price.');
    const name = String(detail?.productNameEn || detail?.productName || '').replace(/[\[\]"]/g, '').slice(0, 180);
    if (!name) throw new BadRequestException('CJ product has no usable English name.');

    const markup = Number(source.markupPercent);
    const sourcePriceNgn = Math.round(sourcePrice * rate * 100) / 100;
    const proposedPrice = Math.round(sourcePriceNgn * (1 + markup / 100) * 100) / 100;
    const externalId = `cj:${pid}`;
    const data = {
      name,
      description: String(detail?.description || '').slice(0, 5000) || null,
      sourcePrice: sourcePriceNgn,
      proposedPrice,
      stock: Math.max(0, Math.min(1000000, Number(detail?.warehouseInventoryNum) || 0)),
      images,
      categoryHint: String(detail?.categoryName || '').slice(0, 120) || null,
      currency: 'NGN',
      status: ProductImportStatus.PENDING,
      reviewNote: null,
      reviewedAt: null,
      reviewedById: null,
      productId: null,
    };
    const existing = await this.prisma.importedProduct.findUnique({ where: { sourceId_externalId: { sourceId, externalId } } });
    if (existing?.status === ProductImportStatus.APPROVED) {
      return { status: 'already-imported', id: existing.id, message: 'This CJ product is already published.' };
    }
    if (existing) return this.prisma.importedProduct.update({ where: { id: existing.id }, data });
    return this.prisma.importedProduct.create({ data: { ...data, sourceId, externalId } });
  }
}
