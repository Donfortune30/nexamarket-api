# NexaMarket Plugin Ecosystem Expansion

## Purpose

Extend the existing reviewed plugin platform across two independently labelled surfaces:

- **Storefront** — customer-facing shopping experiences.
- **Admin** — marketplace configuration, moderation, reporting and operations.

A plugin may target one or both surfaces. The API remains the authority for permissions, configuration, runtime availability and audit records. Storefront code must never receive server-side provider secrets.

## First-party modules

| Module | Surface | Scope |
|---|---|---|
| Nexa Recommendations | Storefront + Admin | Similar, complementary and personalised product recommendations |
| Nexa Smart Search | Storefront + Admin | Search relevance, autocomplete, typo tolerance, filters and search analytics |
| Nexa Wishlist & Alerts | Storefront + Admin | Saved products, price-drop and restock alerts |
| Nexa Reviews & Trust | Storefront + Admin | Verified-purchase reviews, photo reviews, seller ratings and Q&A moderation |
| Nexa Sales Booster | Storefront + Admin | Bundles, cross-sells, upsells and quantity discounts |
| Nexa Rewards & Referrals | Storefront + Admin | Points, referrals, tiers and redemption |
| Nexa Customer Support | Storefront + Admin | Customer support, tickets, FAQs and escalation |
| Nexa Notifications | Storefront + Admin | Order, promotion, browser-push and in-app notifications |
| Nexa Business Intelligence | Admin | Revenue, conversion, product, customer and vendor analytics |
| Nexa Cart Recovery | Storefront + Admin | Abandoned-cart detection, consent-aware recovery and attribution |
| Nexa Order Automation | Admin | Order routing, fulfilment, delivery updates and exceptions |
| Nexa Fraud Protection | Admin | Risk signals, suspicious-order review and payment anomalies |
| Nexa Returns & Refunds | Storefront + Admin | Return authorisation, exchanges, refunds and dispute evidence |
| Nexa Vendor Intelligence | Admin | Seller scorecards, fulfilment and service-level indicators |
| Nexa SEO Manager | Storefront + Admin | Metadata, structured data, canonical URLs, sitemap and indexing |
| Nexa Marketing Automation | Admin | Segments, campaign scheduling, coupon journeys and attribution |

| Nexa Shipping Hub | Storefront + Admin | Delivery-rate and fulfilment visibility |
| Nexa Tax & Invoicing | Storefront + Admin | Tax rules, invoice numbering and downloadable invoices (planned) |
| Nexa Payment Reconciliation | Admin | Payment, attempt and refund reconciliation |
| Nexa Supplier Hub | Admin | Supplier sources, import review queues and supplier connections |
| Nexa API Gateway | Admin | Scoped API credentials, webhooks and usage controls (planned) |
| Nexa Store Designer | Storefront + Admin | Store identity preview and future layout controls |
| Nexa Content Manager | Storefront + Admin | Draft, edit, publish and archive storefront pages, FAQs and announcements |
| Nexa Audit & Compliance | Admin | Plugin execution, developer review and authentication audit summaries |

## Existing capabilities to reuse

The platform already contains product reviews and Q&A, wishlists, price-drop and back-in-stock alerts, rewards, returns, coupons, scheduled promotions, product import review, notifications, support tickets, shipping integrations and seller tools. The expansion must connect and improve those systems rather than introduce competing tables or duplicate customer workflows.

## Current implementation baseline

The first expansion PR wires reviewed Admin Plugin Manager actions to existing services for Smart Search previews, merchandising recommendations, wishlist/price/restock-alert counts, review and Q&A moderation counts, flash-sale previews, rewards ledger summaries, support queues, notification queues, marketplace analytics, stale-cart detection, order/fulfilment status, returns queues and vendor performance snapshots.

These are read-only or preview actions; they do not send campaigns, issue refunds, block payments, alter orders or publish products. Existing customer storefront routes remain the source of truth for their current features.

Fraud Protection now exposes repeated failed-payment signals for manual review only; it does not block payments. SEO Manager audits active product metadata gaps without changing product content. Marketing Automation reports coupons, flash sales and consented newsletter audience counts but does not send campaigns. Their deeper automated workflows remain future work. A public storefront plugin registry and per-feature storefront activation wiring are a subsequent implementation step. The additional specialist suite reuses existing shipping, payments, supplier, store-settings and audit records where available; tax/invoicing, API credential/webhook lifecycle and editorial content management remain planned until their underlying data models and workflows are implemented.

## Delivery and activation policy

The initial catalogue records all 16 first-party modules and their intended surfaces. New entries are marked `PLANNED`, have no runtime actions and cannot be enabled until a reviewed adapter, authorization mapping, tests and any required UI are shipped. Catalogue visibility is not a claim that a feature is implemented.

Each module must ship with:
1. A versioned manifest and least-privilege capabilities.
2. Explicit storefront/admin surface declarations.
3. Server-side validation and tenant/role checks.
4. Audited execution and bounded provider requests.
5. Mobile-responsive UI and accessible empty/error/loading states.
6. Automated tests and a successful deployment check.

## Rollout order

1. Storefront discovery and conversion: Smart Search, Recommendations, Wishlist & Alerts, Reviews & Trust.
2. Core operations: Order Automation, Cart Recovery, Returns & Refunds, Shipping Hub.
3. Growth: Sales Booster, Rewards & Referrals, Marketing Automation, Business Intelligence.
4. Risk and governance: Fraud Protection, Vendor Intelligence, Payment Reconciliation, Audit & Compliance.
5. Content and extensibility: SEO Manager, Store Designer, Content Manager and API Gateway.

## Cost and safety constraints

Prefer first-party logic and free/open integrations. Paid providers remain optional and must not be prerequisites for core marketplace operation. No plugin may execute uploaded code, expose credentials to browsers, bypass payment verification, publish imported supplier products without review, or trigger supplier purchases without an explicit order-fulfilment workflow.
