import { MarketplacePluginKind } from '@prisma/client';

/**
 * First-party ecosystem roadmap catalogue. These entries are intentionally
 * non-runnable until their reviewed adapters and feature contracts ship.
 * A catalogue entry is not an executable plugin and cannot be enabled.
 */
export const ECOSYSTEM_PLUGINS = [
  { slug: 'nexa-recommendations', name: 'Nexa Recommendations', description: 'Admin preview and storefront merchandising recommendations using NexaMarket featured placements, flash sales and existing customer-personalised recommendations.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['recommendations.read'], actions: ['preview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-smart-search', name: 'Nexa Smart Search', description: 'Admin preview of the existing storefront product search and filtering API; relevance, autocomplete and search analytics enhancements remain in progress.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['search.read'], actions: ['preview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'PARTIAL_CORE' },
  { slug: 'nexa-wishlist-alerts', name: 'Nexa Wishlist & Alerts', description: 'Admin overview for existing customer wishlists, price-drop subscriptions and back-in-stock alerts.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['wishlist.manage'], actions: ['overview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-reviews-trust', name: 'Nexa Reviews & Trust', description: 'Admin overview for verified-purchase reviews, product Q&A and moderation queues.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['reviews.moderate'], actions: ['overview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-sales-booster', name: 'Nexa Sales Booster', description: 'Preview active flash-sale placements; bundles and advanced cross-sells remain in progress.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['promotions.manage'], actions: ['preview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'PARTIAL_CORE' },
  { slug: 'nexa-rewards-referrals', name: 'Nexa Rewards & Referrals', description: 'Admin overview for the existing points programme, referral ledger and reward activity.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['loyalty.manage'], actions: ['overview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-customer-support', name: 'Nexa Customer Support', description: 'Admin overview for customer and vendor support ticket queues.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['support.manage'], actions: ['overview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-notifications', name: 'Nexa Notifications', description: 'Admin overview for in-app notification delivery and unread queues.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['notifications.send'], actions: ['overview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-business-intelligence', name: 'Nexa Business Intelligence', description: 'Marketplace operating snapshot using existing orders, payments, products, customers and vendor records.', kind: MarketplacePluginKind.NATIVE, category: 'analytics', capabilities: ['analytics.read'], actions: ['overview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-cart-recovery', name: 'Nexa Cart Recovery', description: 'Detect stale carts for review; automated recovery messages are not sent by this module yet.', kind: MarketplacePluginKind.NATIVE, category: 'marketing', capabilities: ['cart.recover'], actions: ['overview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'PARTIAL_CORE' },
  { slug: 'nexa-order-automation', name: 'Nexa Order Automation', description: 'Order and vendor-fulfilment status overview; automated routing and supplier hand-off remain in progress.', kind: MarketplacePluginKind.NATIVE, category: 'operations', capabilities: ['orders.fulfil'], actions: ['overview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'PARTIAL_CORE' },
  { slug: 'nexa-fraud-protection', name: 'Nexa Fraud Protection', description: 'Risk signals, suspicious-order review and payment anomaly monitoring.', kind: MarketplacePluginKind.NATIVE, category: 'security', capabilities: ['fraud.detect'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'PLANNED' },
  { slug: 'nexa-returns-refunds', name: 'Nexa Returns & Refunds', description: 'Admin overview for existing return, exchange and refund request queues.', kind: MarketplacePluginKind.NATIVE, category: 'operations', capabilities: ['returns.manage'], actions: ['overview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-vendor-intelligence', name: 'Nexa Vendor Intelligence', description: 'Seller and vendor-order performance snapshot; advanced scoring and service-level analytics remain in progress.', kind: MarketplacePluginKind.NATIVE, category: 'analytics', capabilities: ['vendor.analytics'], actions: ['overview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'PARTIAL_CORE' },
  { slug: 'nexa-seo-manager', name: 'Nexa SEO Manager', description: 'Product metadata, structured data, canonical URLs, sitemaps and indexing controls.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['seo.manage'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'PLANNED' },
  { slug: 'nexa-marketing-automation', name: 'Nexa Marketing Automation', description: 'Customer segments, campaign scheduling, coupon journeys and campaign attribution.', kind: MarketplacePluginKind.NATIVE, category: 'marketing', capabilities: ['marketing.segment'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'PARTIAL_CORE' },
] as const;

export const PLUGIN_SURFACES: Record<string, readonly ('STOREFRONT' | 'ADMIN')[]> = {
  'nexa-smart-promotions': ['STOREFRONT', 'ADMIN'],
  'nexa-inventory-automation': ['ADMIN'],
  'nexa-seller-tools': ['ADMIN'],
  'cj-dropshipping': ['ADMIN'],
  'printify': ['ADMIN'],
  'printful': ['ADMIN'],
  'paystack': ['STOREFRONT', 'ADMIN'],
  'monnify': ['STOREFRONT', 'ADMIN'],
  'termii': ['STOREFRONT', 'ADMIN'],
  'brevo': ['STOREFRONT', 'ADMIN'],
  'resend': ['STOREFRONT', 'ADMIN'],
  'nexa-recommendations': ['STOREFRONT', 'ADMIN'],
  'nexa-smart-search': ['STOREFRONT', 'ADMIN'],
  'nexa-wishlist-alerts': ['STOREFRONT', 'ADMIN'],
  'nexa-reviews-trust': ['STOREFRONT', 'ADMIN'],
  'nexa-sales-booster': ['STOREFRONT', 'ADMIN'],
  'nexa-rewards-referrals': ['STOREFRONT', 'ADMIN'],
  'nexa-customer-support': ['STOREFRONT', 'ADMIN'],
  'nexa-notifications': ['STOREFRONT', 'ADMIN'],
  'nexa-business-intelligence': ['ADMIN'],
  'nexa-cart-recovery': ['STOREFRONT', 'ADMIN'],
  'nexa-order-automation': ['ADMIN'],
  'nexa-fraud-protection': ['ADMIN'],
  'nexa-returns-refunds': ['STOREFRONT', 'ADMIN'],
  'nexa-vendor-intelligence': ['ADMIN'],
  'nexa-seo-manager': ['STOREFRONT', 'ADMIN'],
  'nexa-marketing-automation': ['ADMIN'],
};
