# Supplier API integrations

## CJdropshipping (first supported provider)

NexaMarket uses the official CJ API v2.0 endpoints only:
- Authentication: POST /authentication/getAccessToken
- Product search: GET /product/listV2
- Product details: GET /product/query

The adapter exposes admin-only endpoints under /api/v1/admin/product-imports/cj:
- GET status
- GET search?q=...&page=1&countryCode=CN
- POST sources/:sourceId/products/:pid/import

Imported products enter the existing pending review queue; they are not published automatically. The selected source must be active and assigned to an approved NexaMarket seller. The provider product must return at least three HTTPS images. The USD cost is converted to NGN using CJ_USD_NGN_RATE, then the source markup is applied. Keep that rate current; the adapter intentionally refuses imports when it is missing rather than guessing an exchange rate.

Configure these API-service environment variables in Render:
- CJ_API_KEY: API key created in the CJ account after installing the API app.
- CJ_USD_NGN_RATE: current USD-to-NGN conversion rate chosen by the marketplace operator.

Never put provider credentials in browser code or commit them to Git. CJ's official developer documentation describes its product API as free to access, but the supplier account must still authorize API access and CJ may apply its published daily point limits and account eligibility rules.

## Other providers

AliExpress and Alibaba.com are not enabled by default. Their official developer materials describe application review, developer/business qualification, and/or seller authorization. NexaMarket will only activate those adapters after the marketplace has an approved application and an authorized supplier account. No scraping or unofficial endpoints are used.
