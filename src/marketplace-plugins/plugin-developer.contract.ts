export type PluginKind = 'NATIVE' | 'EXTERNAL';

export interface NexaPluginManifest {
  schemaVersion: '1.0';
  id: string;
  name: string;
  version: string;
  description: string;
  kind: PluginKind;
  category: string;
  capabilities: string[];
  actions: string[];
  configFields?: Array<{ key: string; type: 'string' | 'number' | 'boolean'; required?: boolean; secret?: boolean }>;
  minNexaMarketVersion?: string;
}

const CAPABILITIES = new Set([
  'catalog.read', 'catalog.import.stage', 'inventory.read', 'inventory.write', 'inventory.alerts', 'inventory.rules',
  'orders.read', 'orders.fulfil', 'supplier.search', 'supplier.product_import', 'supplier.catalogue', 'print_on_demand', 'payments.initialize', 'payments.verify',
  'payments.refund', 'promotions.manage', 'promotions.schedule', 'campaigns.manage', 'seller.read', 'seller.manage', 'seller.insights', 'seller.workflow',
  'email.send', 'sms.send', 'shipping.quote', 'shipping.track',
  'analytics.read', 'webhooks.receive',
  'search.read', 'recommendations.read', 'shipping.read', 'payments.read', 'supplier.manage', 'storefront.design', 'audit.read', 'wishlist.manage', 'reviews.moderate', 'cart.recover', 'returns.manage',
  'wishlist.read', 'reviews.read', 'cart.read', 'returns.read', 'support.read', 'notifications.read', 'loyalty.read', 'promotions.read', 'orders.read',
  'fraud.detect', 'notifications.send', 'seo.manage', 'support.manage', 'loyalty.manage', 'vendor.analytics', 'marketing.segment', 'storefront.configure', 'payments.reconcile', 'shipping.manage', 'tax.manage', 'content.manage', 'api.manage',
]);
const ACTION = /^[a-z][a-z0-9-]{1,47}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KEY = /^[a-z][a-zA-Z0-9]{0,39}$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function validateNexaPluginManifest(value: unknown): { valid: boolean; errors: string[]; manifest?: NexaPluginManifest } {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { valid: false, errors: ['Manifest must be a JSON object.'] };
  const m = value as Record<string, unknown>;
  if (m.schemaVersion !== '1.0') errors.push('schemaVersion must be 1.0.');
  if (typeof m.id !== 'string' || !SLUG.test(m.id) || m.id.length > 64) errors.push('id must be a lowercase slug (max 64 characters).');
  if (typeof m.name !== 'string' || m.name.trim().length < 2 || m.name.length > 80) errors.push('name must contain 2–80 characters.');
  if (typeof m.version !== 'string' || !SEMVER.test(m.version)) errors.push('version must use semantic versioning (major.minor.patch).');
  if (typeof m.description !== 'string' || m.description.trim().length < 10 || m.description.length > 500) errors.push('description must contain 10–500 characters.');
  if (m.kind !== 'NATIVE' && m.kind !== 'EXTERNAL') errors.push('kind must be NATIVE or EXTERNAL.');
  if (typeof m.category !== 'string' || !/^[a-z][a-z0-9-]{1,31}$/.test(m.category)) errors.push('category must be a lowercase category slug.');
  if (!Array.isArray(m.capabilities) || m.capabilities.length > 20 || m.capabilities.some(x => typeof x !== 'string' || !CAPABILITIES.has(x))) errors.push('capabilities must contain only approved least-privilege capability identifiers.');
  if (!Array.isArray(m.actions) || m.actions.length > 30 || m.actions.some(x => typeof x !== 'string' || !ACTION.test(x)) || (Array.isArray(m.actions) && new Set(m.actions).size !== m.actions.length)) errors.push('actions must be unique lowercase action slugs (max 30).');
  if (m.configFields !== undefined && (!Array.isArray(m.configFields) || m.configFields.length > 30 || m.configFields.some((f: any) => !f || typeof f !== 'object' || !KEY.test(f.key || '') || !['string','number','boolean'].includes(f.type) || (f.required !== undefined && typeof f.required !== 'boolean') || (f.secret !== undefined && typeof f.secret !== 'boolean')))) errors.push('configFields must contain valid typed configuration field definitions.');
  if (m.minNexaMarketVersion !== undefined && (typeof m.minNexaMarketVersion !== 'string' || !SEMVER.test(m.minNexaMarketVersion))) errors.push('minNexaMarketVersion must use semantic versioning.');
  if (errors.length) return { valid: false, errors };
  return { valid: true, errors, manifest: m as unknown as NexaPluginManifest };
}

export const NEXAMARKET_PLUGIN_SDK = {
  name: '@nexamarket/plugin-sdk',
  manifestSchemaVersion: '1.0',
  compatibility: 'Semantic versioning; major API changes require a new SDK major version.',
  execution: 'Plugins execute only through reviewed, server-registered adapters. Manifest upload never executes code.',
  security: ['Least-privilege capabilities', 'Server-side secret vault', 'Admin approval and signed release provenance', 'No eval, dynamic imports, uploaded scripts or arbitrary server code'],
};
