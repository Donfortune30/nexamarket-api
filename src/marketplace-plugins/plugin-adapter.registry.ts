export interface RegisteredPluginAdapter {
  reference: string;
  pluginSlug: string;
  kind: 'NATIVE' | 'EXTERNAL';
  capabilities: readonly string[];
}

/**
 * Explicit allow-list of server adapters compiled into the reviewed API release.
 * Adding a new adapter requires a code-reviewed change and deployment; a database
 * submission or manifest cannot register executable code.
 */
export const REGISTERED_PLUGIN_ADAPTERS: readonly RegisteredPluginAdapter[] = Object.freeze([
  { reference: 'native.nexa-fraud-protection', pluginSlug: 'nexa-fraud-protection', kind: 'NATIVE', capabilities: ['fraud.detect'] },
  { reference: 'native.nexa-seo-manager', pluginSlug: 'nexa-seo-manager', kind: 'NATIVE', capabilities: ['seo.manage'] },
  { reference: 'native.nexa-marketing-automation', pluginSlug: 'nexa-marketing-automation', kind: 'NATIVE', capabilities: ['marketing.segment'] },
  { reference: 'native.nexa-tax-invoicing', pluginSlug: 'nexa-tax-invoicing', kind: 'NATIVE', capabilities: ['tax.manage'] },
  { reference: 'native.nexa-shipping-hub', pluginSlug: 'nexa-shipping-hub', kind: 'NATIVE', capabilities: ['shipping.read'] },
  { reference: 'native.nexa-payment-reconciliation', pluginSlug: 'nexa-payment-reconciliation', kind: 'NATIVE', capabilities: ['payments.read'] },
  { reference: 'native.nexa-supplier-hub', pluginSlug: 'nexa-supplier-hub', kind: 'NATIVE', capabilities: ['supplier.manage'] },
  { reference: 'native.nexa-store-designer', pluginSlug: 'nexa-store-designer', kind: 'NATIVE', capabilities: ['storefront.design'] },
  { reference: 'native.nexa-audit-compliance', pluginSlug: 'nexa-audit-compliance', kind: 'NATIVE', capabilities: ['audit.read'] },
  { reference: 'native.nexa-content-manager', pluginSlug: 'nexa-content-manager', kind: 'NATIVE', capabilities: ['content.manage'] },
  { reference: 'native.nexa-smart-search', pluginSlug: 'nexa-smart-search', kind: 'NATIVE', capabilities: ['search.read'] },
  { reference: 'native.nexa-wishlist-alerts', pluginSlug: 'nexa-wishlist-alerts', kind: 'NATIVE', capabilities: ['wishlist.read'] },
  { reference: 'native.nexa-reviews-trust', pluginSlug: 'nexa-reviews-trust', kind: 'NATIVE', capabilities: ['reviews.read'] },
  { reference: 'native.nexa-sales-booster', pluginSlug: 'nexa-sales-booster', kind: 'NATIVE', capabilities: ['promotions.read'] },
  { reference: 'native.nexa-rewards-referrals', pluginSlug: 'nexa-rewards-referrals', kind: 'NATIVE', capabilities: ['loyalty.read'] },
  { reference: 'native.nexa-customer-support', pluginSlug: 'nexa-customer-support', kind: 'NATIVE', capabilities: ['support.read'] },
  { reference: 'native.nexa-notifications', pluginSlug: 'nexa-notifications', kind: 'NATIVE', capabilities: ['notifications.read'] },
  { reference: 'native.nexa-business-intelligence', pluginSlug: 'nexa-business-intelligence', kind: 'NATIVE', capabilities: ['analytics.read'] },
  { reference: 'native.nexa-cart-recovery', pluginSlug: 'nexa-cart-recovery', kind: 'NATIVE', capabilities: ['cart.read'] },
  { reference: 'native.nexa-order-automation', pluginSlug: 'nexa-order-automation', kind: 'NATIVE', capabilities: ['orders.read'] },
  { reference: 'native.nexa-returns-refunds', pluginSlug: 'nexa-returns-refunds', kind: 'NATIVE', capabilities: ['returns.read'] },
  { reference: 'native.nexa-vendor-intelligence', pluginSlug: 'nexa-vendor-intelligence', kind: 'NATIVE', capabilities: ['vendor.analytics'] },
  { reference: 'native.nexa-recommendations', pluginSlug: 'nexa-recommendations', kind: 'NATIVE', capabilities: ['recommendations.read'] },
  { reference: 'native.nexa-smart-promotions', pluginSlug: 'nexa-smart-promotions', kind: 'NATIVE', capabilities: ['promotions.schedule'] },
  { reference: 'native.nexa-inventory-automation', pluginSlug: 'nexa-inventory-automation', kind: 'NATIVE', capabilities: ['inventory.alerts'] },
  { reference: 'native.nexa-seller-tools', pluginSlug: 'nexa-seller-tools', kind: 'NATIVE', capabilities: ['seller.insights'] },
  { reference: 'suppliers.cj-dropshipping', pluginSlug: 'cj-dropshipping', kind: 'EXTERNAL', capabilities: ['supplier.search', 'supplier.product_import'] },
  { reference: 'suppliers.printify', pluginSlug: 'printify', kind: 'EXTERNAL', capabilities: ['supplier.catalogue'] },
  { reference: 'suppliers.printful', pluginSlug: 'printful', kind: 'EXTERNAL', capabilities: ['supplier.search', 'supplier.catalogue', 'supplier.product_import'] },
]);

export function getRegisteredPluginAdapterByReference(reference: string): RegisteredPluginAdapter | undefined {
  return REGISTERED_PLUGIN_ADAPTERS.find(adapter => adapter.reference === reference);
}

export function getRegisteredPluginAdapterBySlug(pluginSlug: string): RegisteredPluginAdapter | undefined {
  return REGISTERED_PLUGIN_ADAPTERS.find(adapter => adapter.pluginSlug === pluginSlug);
}
