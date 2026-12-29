# Supplier API integrations

## CJdropshipping (first supported provider)

NexaMarket uses the official CJ API v2.0 endpoints only:
- Authentication: POST /authentication/getAccessToken
- Product search: GET /product/listV2
- Product details: GET /product/query

Admin-only endpoints under /api/v1/admin/product-imports/cj:
- GET status
- GET search?q=...&page=1&countryCode=CN
- POST sources/:sourceId/products/:pid/import
- POST exchange-rate/refresh
- POST exchange-rate/override with a JSON body containing rate

Imported products enter the pending review queue and are never published automatically. The selected source must be active and assigned to an approved seller. Products must have at least three HTTPS images.

### Automatic USD-to-NGN conversion

The API retrieves the USD/NGN reference rate from the free, no-key open.er-api.com endpoint. The rate is cached in PostgreSQL with its provider timestamp and next-update time. Admin status reads refresh the rate when due, and imports use the latest cached or refreshed rate. If the provider is temporarily unavailable, the last valid cached rate is retained and marked stale. No exchange-rate environment variable is required.

Admins can force a provider refresh or set a manual override. A manual override remains active until an administrator explicitly refreshes from the provider. Each staged CJ product stores its original USD price and the exact exchange rate used, alongside its NGN source cost and proposed selling price. Existing imported prices are not repriced when the market rate changes.

The provider's rates are reference rates, not guaranteed bank/card settlement rates. The marketplace operator should account for FX spreads, shipping, duties and handling through supplier markup and pricing policy.

### Credentials and usage

Configure only CJ_API_KEY in the NexaMarket API service environment. Never put provider credentials in browser code or commit them to Git. CJ API calls consume account points; consult the CJ account's current point balance and official points table before bulk imports. Do not assume unlimited or cost-free use.

## Other providers

AliExpress and Alibaba.com are not enabled by default. NexaMarket will only activate those adapters after official developer approval and authorized supplier access. No scraping or unofficial endpoints are used.
