# NexaMarket Plugin Platform

## Plugin types
- **NexaMarket-native**: first-party modules shipped and maintained with NexaMarket.
- **External integrations**: provider adapters for authorised third-party APIs.

## Admin API
All endpoints require an authenticated ADMIN:
- GET /api/v1/admin/plugins/catalog
- GET /api/v1/admin/plugins
- POST /api/v1/admin/plugins/:slug/install
- PATCH /api/v1/admin/plugins/:slug/config with { "config": { ... } }
- POST /api/v1/admin/plugins/:slug/enable
- POST /api/v1/admin/plugins/:slug/disable
- DELETE /api/v1/admin/plugins/:slug

## Security
This release is a curated registry, not an arbitrary code uploader. Each manifest declares its plugin type, category, capabilities and configuration fields. External plugins cannot execute merely because they are listed or installed; only verified adapters can be enabled. Arbitrary uploaded scripts and binaries are never loaded into the production API.

Plugin credentials are encrypted using AES-256-GCM before storage. Set PLUGIN_CONFIG_ENCRYPTION_KEY to exactly 32 random bytes encoded as 64 hexadecimal characters in Render's secret environment variables. Never expose this key to the browser. Existing integrations, including CJ, retain their existing server-side credential handling until migrated to the vault.

## Initial catalogue
Native: Nexa Smart Promotions, Nexa Inventory Automation, Nexa Seller Tools.
External: CJdropshipping, Printify and Printful (verified supplier adapters); Paystack, Monnify, Termii, Brevo and Resend remain catalogue-only until their respective adapters are implemented and verified. Catalogue entries without verified runtime adapters cannot be enabled.

## Adapter contract
Future adapters must declare least-privilege capabilities, validate configuration, implement health checks, emit structured audit events, and use documented provider APIs.


## Runtime adapters (initial release)
The first verified runtime adapters are:
- `nexa-smart-promotions`: `process-due` delegates to the existing database-locked scheduled-promotion processor.
- `nexa-inventory-automation`: `low-stock` returns active products at or below a supplied stock threshold (default 5), capped at 200 rows. This first release is read-only; it does not alter stock.
- `nexa-seller-tools`: `overview` returns aggregate counts for approved/pending vendors, active products and active customers.
- `cj-dropshipping`: `status`, `search` and `import` delegate to the existing official CJ API adapter and its existing product-import review queue.

Runtime endpoints (ADMIN only):
- GET /api/v1/admin/plugins/:slug/health
- POST /api/v1/admin/plugins/:slug/actions/:action

A plugin must be installed and enabled before its actions can run. The action name is checked against the adapter's explicit allow-list; unknown plugin/action combinations are rejected. Existing CJ source/vendor assignment, three-image validation, currency conversion, duplicate protection and pending-review rules remain in force.

The first-party adapters reuse existing NexaMarket business services and read-only database operations rather than loading external code. External catalogue entries remain unavailable for activation until a separately reviewed provider adapter is implemented and tested.


## Printify adapter
Printify is the first additional third-party runtime adapter. It uses a merchant Personal Access Token stored in the encrypted plugin vault and calls Printify server-side with a required User-Agent header. Configure the token with the least-privilege scopes `shops.read` and `catalog.read`; `print_providers.read` is required for provider discovery.

Supported actions:
- `shops`: list connected Printify shops.
- `blueprints`: browse/search catalog blueprints with pagination.
- `providers`: list fulfillment providers for a blueprint.
- `variants`: list provider variants for a blueprint.

This adapter is catalogue/provider discovery only. Printify blueprints are blank print-on-demand products: artwork creation, product publishing, order creation and fulfilment have not been wired to NexaMarket checkout in this release. The adapter does not pretend these catalogue records are stocked goods and does not automatically publish them as NexaMarket products.


## Plugin Developer Framework v1

NexaMarket publishes a versioned manifest contract for first-party and approved third-party plugin authors. The contract is available to authenticated administrators at `GET /api/v1/admin/plugins/developer/sdk`; validate a proposed manifest with `POST /api/v1/admin/plugins/developer/validate-manifest` and body `{ "manifest": { ... } }`.

Manifest requirements: schema version 1.0, unique lowercase plugin id, semantic version, bounded metadata, unique action identifiers, typed configuration fields, and capabilities from the NexaMarket least-privilege allow-list. Unknown capabilities and malformed manifests are rejected.

Runtime hardening: an action must be explicitly declared in the installed plugin manifest and implemented by a reviewed server adapter. Plugin action attempts are recorded in MarketplacePluginExecution with plugin, action, actor, outcome, duration and timestamp; the admin execution-history endpoint returns the latest 100 records for a plugin.

Important: v1 is an adapter SDK and validation/approval foundation, not an arbitrary code-upload facility. New plugin packages are not installed or executed directly from ZIPs, URLs or user-submitted JavaScript. External developers submit a manifest and adapter source for code review; NexaMarket maintainers register and deploy approved adapters. This prevents third-party code from inheriting unrestricted API/database access.

## External adapter submission and review workflow

Administrators can create a versioned external-plugin submission using `POST /api/v1/admin/plugins/developer/submissions`. The request includes a valid EXTERNAL manifest, developer contact details, implementation notes and an optional HTTPS source repository URL. Source repositories are recorded for human review only; the platform never fetches or executes submitted code.

- `GET /api/v1/admin/plugins/developer/submissions` lists the latest 100 submissions; an optional `status` query filters the review queue.
- `PATCH /api/v1/admin/plugins/developer/submissions/:id/review` moves a submission to UNDER_REVIEW, NEEDS_CHANGES, APPROVED or REJECTED.
- APPROVED requires a registered adapter reference in the platform's internal identifier format. It is not a command to install, enable or execute the adapter.
- Duplicate plugin ID/version submissions are rejected. Manifests are revalidated server-side and only EXTERNAL plugins are accepted.

The review record stores submitter, reviewer, timestamps, decision notes and adapter reference. Production activation remains a separate controlled deployment/registry operation after security review, tests, capability mapping and release verification.

## Verified adapter registry

The API contains a compiled allow-list in `plugin-adapter.registry.ts`. Runtime access requires both the installed manifest's adapter-ready flag and a matching registered adapter for the plugin slug. Submission approval additionally requires an exact adapter reference whose registered plugin slug matches the submitted manifest ID. A syntactically valid string is not enough.

The registry currently includes the three first-party Nexa adapters plus CJdropshipping and Printify. To onboard a different external provider, maintainers must implement and test its server-side adapter, add its exact reference and least-privilege capabilities to this registry, and deploy that reviewed code before approving the corresponding submission. The registry never loads code from a submitted repository.


## Printful adapter
Printful is an additional verified print-on-demand supplier adapter. It uses a merchant-created private API token stored in the encrypted plugin configuration vault. Create a private token in the Printful Developer Portal and grant only the scopes needed by the endpoints you intend to use. Store/account access may require a store context; use the optional storeId setting only for account-level tokens.

Supported admin runtime actions:
- `stores`: list stores visible to the token.
- `products`: browse the blank-product catalogue; optional query and categoryId filters are applied server-side.
- `product`: retrieve one catalogue product and its available variants/options.

The adapter is discovery-only. It does not create Printful products, generate artwork/mockups, publish listings, create orders, or fulfil NexaMarket checkout orders. Product records are returned as provider catalogue data and are not automatically published into the marketplace. Printful API credentials remain server-side and all calls are HTTPS with bounded timeouts and explicit handling for authentication and rate-limit errors.
