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
  { reference: 'native.nexa-smart-search', pluginSlug: 'nexa-smart-search', kind: 'NATIVE', capabilities: ['search.read'] },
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
