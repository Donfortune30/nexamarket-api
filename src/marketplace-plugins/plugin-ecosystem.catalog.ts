import { MarketplacePluginKind } from '@prisma/client';

/**
 * First-party ecosystem roadmap catalogue. These entries are intentionally
 * non-runnable until their reviewed adapters and feature contracts ship.
 * A catalogue entry is not an executable plugin and cannot be enabled.
 */
export const ECOSYSTEM_PLUGINS = [
  { slug: 'nexa-recommendations', name: 'Nexa Recommendations', description: 'Admin preview and storefront merchandising recommendations using NexaMarket featured placements, flash sales and existing customer-personalised recommendations.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['recommendations.read'], actions: ['preview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-smart-search', name: 'Nexa Smart Search', description: 'Admin preview of the existing storefront product search and filtering API; relevance, autocomplete and search analytics enhancements remain in progress.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['search.read'], actions: ['preview'], configFields: [], adapterReady: true, requiresCredentials: false, implementationStatus: 'PARTIAL_CORE' },
  { slug: 'nexa-wishlist-alerts', name: 'Nexa Wishlist & Alerts', description: 'Saved products, price-drop alerts and back-in-stock notifications.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['wishlist.manage'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-reviews-trust', name: 'Nexa Reviews & Trust', description: 'Verified-purchase reviews, photo reviews, seller ratings and product Q&A moderation.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['reviews.moderate'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-sales-booster', name: 'Nexa Sales Booster', description: 'Bundles, frequently-bought-together offers, cross-sells and quantity discounts.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['promotions.manage'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'PARTIAL_CORE' },
  { slug: 'nexa-rewards-referrals', name: 'Nexa Rewards & Referrals', description: 'Customer points, referral rewards, membership tiers and redemption rules.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['loyalty.manage'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-customer-support', name: 'Nexa Customer Support', description: 'Customer chat, support tickets, FAQs and escalation workflows.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['support.manage'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-notifications', name: 'Nexa Notifications', description: 'Preference-aware order, promotional, browser push and in-app notifications.', kind: MarketplacePluginKind.NATIVE, category: 'storefront', capabilities: ['notifications.send'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-business-intelligence', name: 'Nexa Business Intelligence', description: 'Marketplace revenue, conversion, product, customer and vendor analytics.', kind: MarketplacePluginKind.NATIVE, category: 'analytics', capabilities: ['analytics.read'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-cart-recovery', name: 'Nexa Cart Recovery', description: 'Abandoned-cart detection, consent-aware recovery campaigns and conversion reporting.', kind: MarketplacePluginKind.NATIVE, category: 'marketing', capabilities: ['cart.recover'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'PLANNED' },
  { slug: 'nexa-order-automation', name: 'Nexa Order Automation', description: 'Order routing, fulfilment orchestration, delivery updates and exception handling.', kind: MarketplacePluginKind.NATIVE, category: 'operations', capabilities: ['orders.fulfil'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'PARTIAL_CORE' },
  { slug: 'nexa-fraud-protection', name: 'Nexa Fraud Protection', description: 'Risk signals, suspicious-order review and payment anomaly monitoring.', kind: MarketplacePluginKind.NATIVE, category: 'security', capabilities: ['fraud.detect'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'PLANNED' },
  { slug: 'nexa-returns-refunds', name: 'Nexa Returns & Refunds', description: 'Return authorisation, exchange workflows, refund review and dispute evidence.', kind: MarketplacePluginKind.NATIVE, category: 'operations', capabilities: ['returns.manage'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'EXISTING_CORE' },
  { slug: 'nexa-vendor-intelligence', name: 'Nexa Vendor Intelligence', description: 'Seller scorecards, fulfilment performance, service levels and risk indicators.', kind: MarketplacePluginKind.NATIVE, category: 'analytics', capabilities: ['vendor.analytics'], actions: [], configFields: [], adapterReady: false, requiresCredentials: false, implementationStatus: 'PARTIAL_CORE' },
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
