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
  private cjRequestQueue: Promise<void> = Promise.resolve();
  private lastCjRequestAt = 0;

  private async paceCjRequest() {
    const previous = this.cjRequestQueue;
    let release!: () => void;
    this.cjRequestQueue = new Promise<void>(resolve => { release = resolve; });
    await previous;
    const waitMs = Math.max(0, 1100 - (Date.now() - this.lastCjRequestAt));
    if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
    this.lastCjRequestAt = Date.now();
    release();
  }

  constructor(private readonly prisma: PrismaService) {}

  async status() {
    const exchangeRate = await this.getExchangeRate();
    return {
      provider: 'CJdropshipping',
      configured: Boolean(process.env.CJ_API_KEY),
      mode: 'live-api',
      credentialSource: 'Render environment variables',
      exchangeRate: exchangeRate ? {
        from: 'USD', to: 'NGN', rate: exchangeRate.rate,
        provider: exchangeRate.provider, fetchedAt: exchangeRate.fetchedAt,
        nextUpdateAt: exchangeRate.nextUpdateAt,
        manualOverride: exchangeRate.manualOverride,
        stale: exchangeRate.stale,
      } : null,
      exchangeRateConfigured: Boolean(exchangeRate),
    };
  }

  private async fetchUsdNgnRate() {
    const response = await fetch('https://open.er-api.com/v6/latest/USD', {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new ServiceUnavailableException('Exchange-rate provider returned HTTP ' + response.status + '.');
    const payload = await response.json() as { result?: string; time_last_update_unix?: number; time_next_update_unix?: number; rates?: { NGN?: number } };
    const rate = Number(payload.rates?.NGN);
    if (payload.result !== 'success' || !Number.isFinite(rate) || rate <= 0 || rate > 100000) {
      throw new ServiceUnavailableException('Exchange-rate provider returned an invalid USD/NGN rate.');
    }
    const now = new Date();
    const fetchedAt = Number(payload.time_last_update_unix) > 0 ? new Date(Number(payload.time_last_update_unix) * 1000) : now;
    const nextUpdateAt = Number(payload.time_next_update_unix) > 0
      ? new Date(Number(payload.time_next_update_unix) * 1000)
      : new Date(now.getTime() + 24 * 60 * 60 * 1000);
    return this.prisma.supplierExchangeRate.upsert({
      where: { id: 'USD_NGN' },
      create: { id: 'USD_NGN', rate, provider: 'open.er-api.com', fetchedAt, nextUpdateAt, manualOverride: false },
      update: { rate, provider: 'open.er-api.com', fetchedAt, nextUpdateAt, manualOverride: false, updatedById: null },
    });
  }

  private async getExchangeRate(forceRefresh = false) {
    const cached = await this.prisma.supplierExchangeRate.findUnique({ where: { id: 'USD_NGN' } });
    if (!forceRefresh && cached?.manualOverride) return { ...cached, rate: Number(cached.rate), stale: false };
    if (!forceRefresh && cached && cached.nextUpdateAt.getTime() > Date.now()) {
      return { ...cached, rate: Number(cached.rate), stale: false };
    }
    try {
      const refreshed = await this.fetchUsdNgnRate();
      return { ...refreshed, rate: Number(refreshed.rate), stale: false };
    } catch (error) {
      if (cached) return { ...cached, rate: Number(cached.rate), stale: true };
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException('Unable to obtain a USD-to-NGN rate and no cached rate is available.');
    }
  }

  async refreshExchangeRate() {
    try {
      const refreshed = await this.fetchUsdNgnRate();
      return { from: 'USD', to: 'NGN', rate: Number(refreshed.rate), provider: refreshed.provider, fetchedAt: refreshed.fetchedAt, nextUpdateAt: refreshed.nextUpdateAt, manualOverride: false, stale: false };
    } catch {
      throw new ServiceUnavailableException('Could not refresh the USD/NGN rate. The previous cached rate has been retained.');
    }
  }

  async overrideExchangeRate(value: unknown, adminId: string) {
    const rate = Number(value);
    if (!Number.isFinite(rate) || rate < 1 || rate > 100000) {
      throw new BadRequestException('Enter a valid USD-to-NGN rate between 1 and 100,000.');
    }
    const now = new Date();
    const saved = await this.prisma.supplierExchangeRate.upsert({
      where: { id: 'USD_NGN' },
      create: { id: 'USD_NGN', rate, provider: 'admin-override', fetchedAt: now, nextUpdateAt: new Date(now.getTime() + 365 * 86400000), manualOverride: true, updatedById: adminId },
      update: { rate, provider: 'admin-override', fetchedAt: now, nextUpdateAt: new Date(now.getTime() + 365 * 86400000), manualOverride: true, updatedById: adminId },
    });
    return { from: 'USD', to: 'NGN', rate: Number(saved.rate), provider: saved.provider, fetchedAt: saved.fetchedAt, nextUpdateAt: saved.nextUpdateAt, manualOverride: true, stale: false };
  }

  private isSuccessful(payload: CjEnvelope<unknown>): boolean {
    // CJ documents success as HTTP 200 and code 200, code 0, or no code field.
    return payload.code === undefined || payload.code === 200 || payload.code === 0;
  }

  private async requestToken(endpoint: 'getAccessToken' | 'refreshAccessToken', body: Record<string, string>): Promise<CjToken> {
    await this.paceCjRequest();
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
      await this.paceCjRequest();
      const response = await fetch(url, {
        headers: { 'CJ-Access-Token': token.accessToken, accept: 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
      const raw = await response.text();
      let payload: CjEnvelope<T> & { pointsInfo?: { usedToday?: number; remaining?: number; total?: number; required?: number } };
      try { payload = JSON.parse(raw) as typeof payload; }
      catch { throw new ServiceUnavailableException(`CJ API returned HTTP ${response.status} without a readable response.`); }
      if (!response.ok) {
        const message = String(payload.message || `CJ API returned HTTP ${response.status}.`);
        if (response.status === 429 && /one ip limit 3 users/i.test(message)) {
          throw new ServiceUnavailableException(
            `CJ rejected the request because its shared-IP rule allows only 3 different CJ accounts per IP in a rolling 24-hour period. NexaMarket's Render outbound IP has already been used by 3 CJ accounts. This is not your daily API-points quota. Do not keep retrying; wait for CJ's 24-hour IP window to reset, or ask CJ whether your account is eligible for IP Whitelist (sales level 2+). Changing your phone network or VPN will not change the Render server IP.`,
          );
        }
        const points = payload.pointsInfo;
        if (response.status === 429 && points) {
          throw new ServiceUnavailableException(`${message} (used today: ${points.usedToday ?? 'unknown'}, remaining: ${points.remaining ?? 'unknown'}, required: ${points.required ?? 'unknown'}). Check your CJ API points quota; waiting will not restore exhausted daily points.`);
        }
        if (response.status === 429) {
          throw new ServiceUnavailableException(`CJ is rate-limiting NexaMarket (HTTP 429): ${message} Wait at least one second before searching again. The integration now spaces its API calls to respect CJ's request-frequency limit.`);
        }
        throw new ServiceUnavailableException(`CJ API returned HTTP ${response.status}: ${message}`);
      }
      return payload;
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
    const exchangeRate = await this.getExchangeRate();
    if (!exchangeRate) throw new ServiceUnavailableException('A current USD-to-NGN exchange rate is unavailable.');
    const rate = exchangeRate.rate;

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
      sourcePriceUsd: sourcePrice,
      exchangeRate: rate,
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
