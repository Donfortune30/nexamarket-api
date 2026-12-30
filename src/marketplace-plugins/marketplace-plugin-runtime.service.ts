import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { MarketplacePluginStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CjSupplierService } from '../product-imports/cj-supplier.service';
import { ProductImportsService } from '../product-imports/product-imports.service';
import { ScheduledPromotionsService } from '../scheduled-promotions/scheduled-promotions.service';
import { MerchandisingService } from '../merchandising/merchandising.service';
import { ProductsService } from '../products/products.service';
import { MarketplacePluginsService } from './marketplace-plugins.service';
import { PrintifySupplierService } from './printify-supplier.service';
import { PrintfulSupplierService } from './printful-supplier.service';
import { StoreContentPagesService } from './store-content-pages.service';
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
    private readonly contentPages: StoreContentPagesService,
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
        case 'nexa-wishlist-alerts':
        case 'nexa-reviews-trust':
        case 'nexa-rewards-referrals':
        case 'nexa-customer-support':
        case 'nexa-notifications':
        case 'nexa-business-intelligence':
        case 'nexa-cart-recovery':
        case 'nexa-order-automation':
        case 'nexa-returns-refunds':
        case 'nexa-vendor-intelligence':
          if (action === 'overview') return this.coreOverview(slug);
          break;
        case 'nexa-sales-booster':
          if (action === 'preview') return { flashSales: await this.merchandising.listFlashSalesPublic(), generatedAt: new Date().toISOString() };
          break;
        case 'nexa-shipping-hub':
        case 'nexa-payment-reconciliation':
        case 'nexa-supplier-hub':
        case 'nexa-audit-compliance':
          if (action === 'overview') return this.coreOverview(slug);
          break;
        case 'nexa-store-designer':
          if (action === 'preview') return this.storeDesignerPreview();
          break;
        case 'nexa-tax-invoicing':
          if (action === 'overview') return { totalRules: await this.prisma.taxRule.count(), activeRules: await this.prisma.taxRule.count({ where: { isActive: true } }) };
          if (action === 'list-rules') return this.prisma.taxRule.findMany({ orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }] });
          if (action === 'save-rule') {
            const name = String(input.name ?? '').trim();
            const country = String(input.country ?? '').trim();
            const rate = Number(input.ratePercent);
            if (name.length < 2 || !country || !Number.isFinite(rate) || rate < 0 || rate > 100) throw new BadRequestException('Provide a rule name, country and a tax rate from 0 to 100.');
            const data = { name: name.slice(0,120), country: country.slice(0,80), state: input.state ? String(input.state).trim().slice(0,100) : null, ratePercent: new Prisma.Decimal(rate), appliesToShipping: input.appliesToShipping === true, isActive: input.isActive === true, priority: Math.max(0, Math.min(1000, Math.trunc(Number(input.priority ?? 0)))) };
            return input.id ? this.prisma.taxRule.update({ where: { id: String(input.id) }, data }) : this.prisma.taxRule.create({ data });
          }
          if (action === 'delete-rule') return this.prisma.taxRule.delete({ where: { id: String(input.id ?? '') } });
          break;
        case 'nexa-content-manager':
          if (action === 'list-pages') return this.contentPages.list();
          if (action === 'create-page' || action === 'update-page') return this.contentPages.save(input as any, actorId);
          if (action === 'publish-page') return this.contentPages.publish(String(input.id ?? ''), actorId);
          if (action === 'archive-page') return this.contentPages.archive(String(input.id ?? ''), actorId);
          break;
        case 'nexa-fraud-protection':
          if (action === 'scan') return this.fraudRiskScan();
          break;
        case 'nexa-seo-manager':
          if (action === 'audit') return this.seoAudit();
          break;
        case 'nexa-marketing-automation':
          if (action === 'overview') return this.marketingOverview();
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
    if (slug === 'nexa-wishlist-alerts' && action === 'overview') return 'wishlist.read';
    if (slug === 'nexa-reviews-trust' && action === 'overview') return 'reviews.read';
    if (slug === 'nexa-sales-booster' && action === 'preview') return 'promotions.read';
    if (slug === 'nexa-shipping-hub' && action === 'overview') return 'shipping.read';
    if (slug === 'nexa-payment-reconciliation' && action === 'overview') return 'payments.read';
    if (slug === 'nexa-supplier-hub' && action === 'overview') return 'supplier.manage';
    if (slug === 'nexa-store-designer' && action === 'preview') return 'storefront.design';
    if (slug === 'nexa-audit-compliance' && action === 'overview') return 'audit.read';
    if (slug === 'nexa-fraud-protection' && action === 'scan') return 'fraud.detect';
    if (slug === 'nexa-tax-invoicing' && ['overview','list-rules','save-rule','delete-rule'].includes(action)) return 'tax.manage';
    if (slug === 'nexa-content-manager' && ['list-pages', 'create-page', 'update-page', 'publish-page', 'archive-page'].includes(action)) return 'content.manage';
    if (slug === 'nexa-seo-manager' && action === 'audit') return 'seo.manage';
    if (slug === 'nexa-marketing-automation' && action === 'overview') return 'marketing.segment';
    if (slug === 'nexa-rewards-referrals' && action === 'overview') return 'loyalty.read';
    if (slug === 'nexa-customer-support' && action === 'overview') return 'support.read';
    if (slug === 'nexa-notifications' && action === 'overview') return 'notifications.read';
    if (slug === 'nexa-business-intelligence' && action === 'overview') return 'analytics.read';
    if (slug === 'nexa-cart-recovery' && action === 'overview') return 'cart.read';
    if (slug === 'nexa-order-automation' && action === 'overview') return 'orders.read';
    if (slug === 'nexa-returns-refunds' && action === 'overview') return 'returns.read';
    if (slug === 'nexa-vendor-intelligence' && action === 'overview') return 'vendor.analytics';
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

  private async storeDesignerPreview() {
    const settings = await this.prisma.storeSettings.findUnique({
      where: { id: 'default' },
      select: { storeName: true, tagline: true, description: true, logoUrl: true, announcement: true, updatedAt: true },
    });
    return { settings, changesApplied: 0, note: 'Preview only. Banking and payout details are never exposed.', generatedAt: new Date().toISOString() };
  }

  private async fraudRiskScan() {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const attempts = await this.prisma.paymentAttempt.groupBy({
      by: ['paymentId'],
      where: { status: 'FAILED', createdAt: { gte: since } },
      _count: { _all: true },
    });
    const flagged = attempts.filter(item => item._count._all >= 3).slice(0, 50);
    const payments = flagged.length ? await this.prisma.payment.findMany({
      where: { id: { in: flagged.map(item => item.paymentId) } },
      select: { id: true, status: true, amount: true, currency: true, createdAt: true, order: { select: { id: true, orderNumber: true, status: true, createdAt: true } } },
    }) : [];
    const byId = new Map(payments.map(payment => [payment.id, payment]));
    return {
      windowHours: 24,
      failureThreshold: 3,
      flaggedPaymentCount: flagged.length,
      items: flagged.flatMap(item => {
        const payment = byId.get(item.paymentId);
        return payment ? [{ paymentId: payment.id, failedAttempts: item._count._all, paymentStatus: payment.status, amount: payment.amount.toString(), currency: payment.currency, order: payment.order }] : [];
      }),
      actionTaken: 'NONE',
      generatedAt: new Date().toISOString(),
    };
  }

  private async seoAudit() {
    const products = await this.prisma.product.findMany({
      where: { status: 'ACTIVE', vendor: { status: 'APPROVED' } },
      select: { id: true, name: true, slug: true, description: true, images: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
      take: 500,
    });
    const issues = products.flatMap(product => {
      const missing: string[] = [];
      if (!product.description?.trim()) missing.push('missing_description');
      if (!product.images || product.images.length === 0) missing.push('missing_primary_image');
      if (!product.slug?.trim()) missing.push('missing_slug');
      return missing.length ? [{ productId: product.id, productName: product.name, issues: missing }] : [];
    });
    return {
      productsAudited: products.length,
      truncated: products.length === 500,
      productsWithIssues: issues.length,
      missingDescriptions: issues.filter(item => item.issues.includes('missing_description')).length,
      missingImages: issues.filter(item => item.issues.includes('missing_primary_image')).length,
      examples: issues.slice(0, 50),
      changesApplied: 0,
      generatedAt: new Date().toISOString(),
    };
  }

  private async marketingOverview() {
    const now = new Date();
    const [activeCoupons, upcomingCoupons, activeFlashSales, subscribedNewsletter, unsubscribedNewsletter] = await Promise.all([
      this.prisma.coupon.count({ where: { isActive: true, startsAt: { lte: now }, endsAt: { gt: now } } }),
      this.prisma.coupon.count({ where: { isActive: true, startsAt: { gt: now } } }),
      this.prisma.flashSale.count({ where: { isActive: true, startsAt: { lte: now }, endsAt: { gt: now } } }),
      this.prisma.newsletterSubscription.count({ where: { status: 'SUBSCRIBED' } }),
      this.prisma.newsletterSubscription.count({ where: { status: 'UNSUBSCRIBED' } }),
    ]);
    return { activeCoupons, upcomingCoupons, activeFlashSales, consentedNewsletterSubscribers: subscribedNewsletter, unsubscribedNewsletter, outboundMessagesSent: 0, generatedAt: now.toISOString() };
  }

  private async coreOverview(slug: string): Promise<Record<string, unknown>> {
    const generatedAt = new Date().toISOString();
    switch (slug) {
      case 'nexa-shipping-hub': {
        const [activeRates, totalRates, vendorOrders] = await Promise.all([
          this.prisma.shippingRate.count({ where: { isActive: true } }),
          this.prisma.shippingRate.count(),
          this.prisma.vendorOrder.groupBy({ by: ['status'], _count: { _all: true } }),
        ]);
        return { activeDeliveryRates: activeRates, totalDeliveryRates: totalRates, vendorOrdersByStatus: vendorOrders, generatedAt };
      }
      case 'nexa-payment-reconciliation': {
        const [payments, attempts, refunds, successfulAmount] = await Promise.all([
          this.prisma.payment.groupBy({ by: ['status'], _count: { _all: true } }),
          this.prisma.paymentAttempt.groupBy({ by: ['status'], _count: { _all: true } }),
          this.prisma.refundRequest.groupBy({ by: ['status'], _count: { _all: true } }),
          this.prisma.payment.aggregate({ where: { status: 'SUCCESS' }, _sum: { amount: true } }),
        ]);
        return { paymentsByStatus: payments, attemptsByStatus: attempts, refundsByStatus: refunds, successfulPaymentAmount: successfulAmount._sum.amount?.toString() ?? '0', generatedAt };
      }
      case 'nexa-supplier-hub': {
        const [activeSources, sources, imports, supplierPlugins] = await Promise.all([
          this.prisma.productImportSource.count({ where: { isActive: true } }),
          this.prisma.productImportSource.count(),
          this.prisma.importedProduct.groupBy({ by: ['status'], _count: { _all: true } }),
          this.prisma.marketplacePlugin.findMany({ where: { slug: { in: ['cj-dropshipping', 'printify', 'printful'] } }, select: { slug: true, status: true } }),
        ]);
        return { activeImportSources: activeSources, totalImportSources: sources, importedProductsByStatus: imports, supplierPlugins, generatedAt };
      }
      case 'nexa-audit-compliance': {
        const [executions, submissions, authEvents] = await Promise.all([
          this.prisma.marketplacePluginExecution.groupBy({ by: ['status'], _count: { _all: true } }),
          this.prisma.marketplacePluginSubmission.groupBy({ by: ['status'], _count: { _all: true } }),
          this.prisma.authAuditEvent.groupBy({ by: ['eventType', 'success'], _count: { _all: true } }),
        ]);
        return { pluginExecutionsByStatus: executions, developerSubmissionsByStatus: submissions, authenticationEvents: authEvents, generatedAt };
      }
      case 'nexa-wishlist-alerts': {
        const [savedItems, priceAlerts, restockAlerts] = await Promise.all([
          this.prisma.wishlistItem.count(),
          this.prisma.priceDropSubscription.count({ where: { isActive: true } }),
          this.prisma.backInStockSubscription.count({ where: { active: true } }),
        ]);
        return { savedItems, activePriceAlerts: priceAlerts, activeRestockAlerts: restockAlerts, generatedAt };
      }
      case 'nexa-reviews-trust': {
        const [approvedReviews, hiddenReviews, verifiedReviews, openQuestions, answeredQuestions, rating] = await Promise.all([
          this.prisma.productReview.count({ where: { status: 'APPROVED' } }),
          this.prisma.productReview.count({ where: { status: 'HIDDEN' } }),
          this.prisma.productReview.count({ where: { status: 'APPROVED', verifiedPurchase: true } }),
          this.prisma.productQuestion.count({ where: { status: 'OPEN' } }),
          this.prisma.productQuestion.count({ where: { status: 'ANSWERED' } }),
          this.prisma.productReview.aggregate({ where: { status: 'APPROVED' }, _avg: { rating: true } }),
        ]);
        return { approvedReviews, hiddenReviews, verifiedReviews, openQuestions, answeredQuestions, averageRating: rating._avg.rating, generatedAt };
      }
      case 'nexa-rewards-referrals': {
        const [program, entries, points] = await Promise.all([
          this.prisma.rewardProgram.findUnique({ where: { id: 'default' } }),
          this.prisma.rewardLedgerEntry.count(),
          this.prisma.rewardLedgerEntry.aggregate({ _sum: { pointsDelta: true } }),
        ]);
        return { programActive: Boolean(program?.isActive), ledgerEntries: entries, netPointsIssued: points._sum.pointsDelta ?? 0, generatedAt };
      }
      case 'nexa-customer-support': {
        const [open, inProgress, resolved, total] = await Promise.all([
          this.prisma.supportTicket.count({ where: { status: 'OPEN' } }),
          this.prisma.supportTicket.count({ where: { status: 'IN_PROGRESS' } }),
          this.prisma.supportTicket.count({ where: { status: 'RESOLVED' } }),
          this.prisma.supportTicket.count(),
        ]);
        return { open, inProgress, resolved, total, generatedAt };
      }
      case 'nexa-notifications': {
        const [total, unread] = await Promise.all([
          this.prisma.notification.count(),
          this.prisma.notification.count({ where: { readAt: null } }),
        ]);
        return { total, unread, generatedAt };
      }
      case 'nexa-business-intelligence': {
        const [products, customers, vendors, paidOrders, grossSales] = await Promise.all([
          this.prisma.product.count({ where: { status: 'ACTIVE' } }),
          this.prisma.user.count({ where: { role: 'CUSTOMER', isActive: true } }),
          this.prisma.vendor.count({ where: { status: 'APPROVED' } }),
          this.prisma.order.count({ where: { status: { notIn: ['CANCELLED', 'REFUNDED'] }, payment: { is: { status: 'SUCCESS' } } } }),
          this.prisma.order.aggregate({ where: { status: { notIn: ['CANCELLED', 'REFUNDED'] }, payment: { is: { status: 'SUCCESS' } } }, _sum: { total: true } }),
        ]);
        return { activeProducts: products, activeCustomers: customers, approvedVendors: vendors, successfulOrders: paidOrders, grossSales: grossSales._sum.total?.toString() ?? '0', generatedAt };
      }
      case 'nexa-cart-recovery': {
        const cutoff = new Date(Date.now() - 60 * 60 * 1000);
        const [totalCarts, staleCarts] = await Promise.all([
          this.prisma.cart.count({ where: { items: { some: {} } } }),
          this.prisma.cart.count({ where: { updatedAt: { lt: cutoff }, items: { some: {} } } }),
        ]);
        return { cartsWithItems: totalCarts, staleCartCandidates: staleCarts, inactivityWindowMinutes: 60, messagesSent: 0, generatedAt };
      }
      case 'nexa-order-automation': {
        const [orders, vendorOrders] = await Promise.all([
          this.prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
          this.prisma.vendorOrder.groupBy({ by: ['status'], _count: { _all: true } }),
        ]);
        return { ordersByStatus: orders, vendorOrdersByStatus: vendorOrders, generatedAt };
      }
      case 'nexa-returns-refunds': {
        const [requests, refunds] = await Promise.all([
          this.prisma.returnRequest.groupBy({ by: ['status'], _count: { _all: true } }),
          this.prisma.refundRequest.groupBy({ by: ['status'], _count: { _all: true } }),
        ]);
        return { requestsByStatus: requests, refundsByStatus: refunds, generatedAt };
      }
      case 'nexa-vendor-intelligence': {
        const [approvedVendors, pendingVendors, activeProducts, vendorOrders] = await Promise.all([
          this.prisma.vendor.count({ where: { status: 'APPROVED' } }),
          this.prisma.vendor.count({ where: { status: 'PENDING' } }),
          this.prisma.product.count({ where: { status: 'ACTIVE', vendor: { status: 'APPROVED' } } }),
          this.prisma.vendorOrder.groupBy({ by: ['status'], _count: { _all: true } }),
        ]);
        return { approvedVendors, pendingVendors, activeProducts, vendorOrdersByStatus: vendorOrders, generatedAt };
      }
      default:
        throw new NotFoundException('No core overview is registered for this plugin.');
    }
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
