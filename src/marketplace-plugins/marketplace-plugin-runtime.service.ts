import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { MarketplacePluginStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CjSupplierService } from '../product-imports/cj-supplier.service';
import { ProductImportsService } from '../product-imports/product-imports.service';
import { ScheduledPromotionsService } from '../scheduled-promotions/scheduled-promotions.service';
import { MerchandisingService } from '../merchandising/merchandising.service';
import { ProductsService } from '../products/products.service';
import { MarketplacePluginsService } from './marketplace-plugins.service';
import { PrintifySupplierService } from './printify-supplier.service';
import { PrintfulSupplierService } from './printful-supplier.service';
import { getRegisteredPluginAdapterBySlug } from './plugin-adapter.registry';

type PluginInput = Record<string, unknown>;

@Injectable()
export class MarketplacePluginRuntimeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cj: CjSupplierService,
    private readonly promotions: ScheduledPromotionsService,
    private readonly merchandising: MerchandisingService,
    private readonly products: ProductsService,
    private readonly registry: MarketplacePluginsService,
    private readonly printify: PrintifySupplierService,
    private readonly printful: PrintfulSupplierService,
    private readonly productImports: ProductImportsService,
  ) {}

  async health(slug: string) {
    const plugin = await this.getEnabledPlugin(slug, false);
    let provider: Record<string, unknown> = { ready: true };
    if (slug === 'cj-dropshipping') provider = await this.cj.status();
    if (slug === 'printify') { const config=await this.registry.runtimeConfig(slug); provider=await this.printify.health(String(config.apiToken??'')); }
    if (slug === 'printful') { const config=await this.registry.runtimeConfig(slug); provider=await this.printful.health(String(config.apiToken??''), config.storeId ? String(config.storeId) : undefined); }
    return { slug, status: plugin.status, adapter: 'registered', runtime: 'ready', provider, checkedAt: new Date().toISOString() };
  }

  async execute(slug: string, action: string, input: PluginInput = {}, actorId?: string) {
    const plugin = await this.getEnabledPlugin(slug, true);
    const declaredActions = (plugin.manifest as { actions?: unknown; capabilities?: unknown } | null)?.actions;
    const declaredCapabilities = (plugin.manifest as { capabilities?: unknown } | null)?.capabilities;
    if (!Array.isArray(declaredActions) || !declaredActions.includes(action)) throw new BadRequestException('Action is not declared in this plugin manifest.');
    const requiredCapability = this.requiredCapability(slug, action);
    if (!requiredCapability || !Array.isArray(declaredCapabilities) || !declaredCapabilities.includes(requiredCapability)) throw new BadRequestException('The plugin manifest does not grant the capability required for this action.');
    const startedAt = Date.now();
    let executionError: unknown;
    try {
      const config = ['printify','printful'].includes(slug) ? await this.registry.runtimeConfig(slug) : {};
      switch (slug) {
        case 'nexa-smart-search':
          if (action === 'preview') {
            const query: Record<string, string | undefined> = {
              q: String(input.query ?? '').trim().slice(0, 100),
              category: input.category ? String(input.category).slice(0, 80) : undefined,
              minPrice: input.minPrice !== undefined ? String(input.minPrice) : undefined,
              maxPrice: input.maxPrice !== undefined ? String(input.maxPrice) : undefined,
              inStockOnly: input.inStockOnly === undefined ? undefined : String(input.inStockOnly),
              sort: input.sort ? String(input.sort) : undefined,
              page: input.page ? String(input.page) : '1',
              limit: input.limit ? String(input.limit) : '12',
            };
            return this.products.listPublic(query);
          }
          break;
        case 'nexa-recommendations':
          if (action === 'preview') return { featured: await this.merchandising.listFeatured(), flashSales: await this.merchandising.listFlashSalesPublic(), generatedAt: new Date().toISOString() };
          break;
        case 'nexa-smart-promotions':
          if (action === 'process-due') return this.promotions.processDuePromotions();
          break;
        case 'nexa-inventory-automation':
          if (action === 'low-stock') return this.lowStock(input);
          break;
        case 'nexa-seller-tools':
          if (action === 'overview') return this.sellerOverview();
          break;
        case 'printify': {
          const token=String(config.apiToken??'').trim();
          if(!token) throw new BadRequestException('Configure the Printify personal access token before using this plugin.');
          if(action==='shops') return this.printify.shops(token);
          if(action==='blueprints') return this.printify.blueprints(token,String(input.query??''),Number(input.page??1));
          if(action==='providers') return this.printify.providers(token,input.blueprintId);
          if(action==='variants') return this.printify.variants(token,input.blueprintId,input.providerId);
          break;
        }
        case 'printful': {
          const token=String(config.apiToken??'').trim();
          if(!token) throw new BadRequestException('Configure the Printful private API token before using this plugin.');
          if(action==='stores') return this.printful.stores(token);
          if(action==='store-products') return this.printful.storeProducts(token,config.storeId?String(config.storeId):undefined,String(input.query??''),Number(input.offset??0));
          if(action==='store-product') return this.printful.storeProduct(token,input.productId,config.storeId?String(config.storeId):undefined);
          if(action==='stage-import') {
            const sourceId=String(input.sourceId??'').trim(), productId=input.productId;
            if(!sourceId||!productId)throw new BadRequestException('sourceId and productId are required.');
            const detail=await this.printful.storeProduct(token,productId,config.storeId?String(config.storeId):undefined);
            return this.productImports.stagePrintfulProduct(sourceId,detail.product);
          }
          if(action==='products') return this.printful.products(token,String(input.query??''),input.categoryId?String(input.categoryId):undefined);
          if(action==='product') return this.printful.product(token,input.productId);
          break;
        }
        case 'cj-dropshipping':
          if (action === 'status') return this.cj.status();
          if (action === 'search') {
            const query = String(input.query ?? '').trim();
            const page = Number(input.page ?? 1);
            const countryCode = String(input.countryCode ?? 'CN').slice(0, 2).toUpperCase();
            return this.cj.search(query, page, countryCode);
          }
          if (action === 'import') {
            const sourceId = String(input.sourceId ?? '');
            const productId = String(input.productId ?? '');
            if (!sourceId || !productId) throw new BadRequestException('sourceId and productId are required.');
            return this.cj.stageProduct(sourceId, productId);
          }
          break;
      }
      throw new NotFoundException('This action is not registered for the selected plugin.');
    } catch (error) {
      executionError = error;
      throw error;
    } finally {
      await this.recordExecution(slug, action, actorId, startedAt, executionError);
    }
  }

  async executions(slug: string) {
    const installed = await this.prisma.marketplacePlugin.findUnique({ where: { slug }, select: { slug: true } });
    if (!installed) throw new NotFoundException('Plugin is not installed.');
    return this.prisma.marketplacePluginExecution.findMany({ where: { pluginSlug: slug }, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  private requiredCapability(slug: string, action: string): string | null {
    if (slug === 'nexa-smart-search' && action === 'preview') return 'search.read';
    if (slug === 'nexa-recommendations' && action === 'preview') return 'recommendations.read';
    if (slug === 'nexa-smart-promotions' && action === 'process-due') return 'promotions.schedule';
    if (slug === 'nexa-inventory-automation' && action === 'low-stock') return 'inventory.alerts';
    if (slug === 'nexa-seller-tools' && action === 'overview') return 'seller.insights';
    if (slug === 'cj-dropshipping' && ['status', 'search'].includes(action)) return 'supplier.search';
    if (slug === 'cj-dropshipping' && action === 'import') return 'supplier.product_import';
    if (slug === 'printify' && ['shops', 'blueprints', 'providers', 'variants'].includes(action)) return 'supplier.catalogue';
    if (slug === 'printful' && ['stores','store-products','store-product'].includes(action)) return 'supplier.catalogue';
    if (slug === 'printful' && ['products','product'].includes(action)) return 'supplier.search';
    if (slug === 'printful' && action === 'stage-import') return 'supplier.product_import';
    return null;
  }

  private async recordExecution(slug: string, action: string, actorId: string | undefined, startedAt: number, error?: unknown) {
    await this.prisma.marketplacePluginExecution.create({ data: { pluginSlug: slug, action, actorId, status: error ? 'FAILED' : 'SUCCEEDED', durationMs: Math.max(0, Date.now() - startedAt), errorCode: error && typeof error === 'object' && 'status' in error ? String((error as any).status) : null } });
  }

  private async getEnabledPlugin(slug: string, requireEnabled: boolean) {
    const plugin = await this.prisma.marketplacePlugin.findUnique({ where: { slug } });
    if (!plugin) throw new NotFoundException('Install this plugin before using its runtime.');
    if (requireEnabled && plugin.status !== MarketplacePluginStatus.ENABLED) throw new ConflictException('Enable this plugin before running its actions.');
    const manifest = plugin.manifest as { adapterReady?: boolean } | null;
    if (!manifest?.adapterReady || !getRegisteredPluginAdapterBySlug(slug)) throw new ServiceUnavailableException('No verified runtime adapter is registered for this plugin yet.');
    return plugin;
  }

  private async lowStock(input: PluginInput) {
    const raw = input.threshold === undefined ? 5 : Number(input.threshold);
    if (!Number.isInteger(raw) || raw < 0 || raw > 10000) throw new BadRequestException('threshold must be a whole number between 0 and 10,000.');
    const products = await this.prisma.product.findMany({
      where: { status: 'ACTIVE', stock: { lte: raw }, vendor: { status: 'APPROVED' } },
      select: { id: true, name: true, stock: true, vendor: { select: { id: true, name: true } } },
      orderBy: [{ stock: 'asc' }, { name: 'asc' }], take: 200,
    });
    return { threshold: raw, count: products.length, truncated: products.length === 200, products, generatedAt: new Date().toISOString() };
  }

  private async sellerOverview() {
    const [approvedVendors, pendingVendors, activeProducts, customers] = await Promise.all([
      this.prisma.vendor.count({ where: { status: 'APPROVED' } }),
      this.prisma.vendor.count({ where: { status: 'PENDING' } }),
      this.prisma.product.count({ where: { status: 'ACTIVE' } }),
      this.prisma.user.count({ where: { role: 'CUSTOMER', isActive: true } }),
    ]);
    return { approvedVendors, pendingVendors, activeProducts, activeCustomers: customers, generatedAt: new Date().toISOString() };
  }
}
