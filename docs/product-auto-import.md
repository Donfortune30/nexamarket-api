# Supplier product auto-import

The admin-only API is rooted at `/api/v1/admin/product-imports`.

1. Create a source with a name, approved seller ID, optional HTTPS CSV feed URL, and NGN markup percentage.
2. Trigger a remote feed import or submit CSV content to the `csv` endpoint.
3. Review the imported queue. Imports never appear in the public catalogue while pending.
4. Approve only records with at least three HTTPS product images and an approved source seller. Approval creates a normal active marketplace product and an initial stock audit record.

CSV requires `id` (or `sku`), `name` (or `title`), and `price`. Optional fields are `stock`, `description`, `images`, `category`, and `currency`. Image URLs are pipe- or semicolon-separated. Only NGN rows are accepted.

Feed fetches have a 15-second timeout, reject redirects, limit payloads to 2 MB and 1,000 rows, and block HTTPS URLs containing credentials or targeting obvious local/private hosts. Connect only supplier feeds for which NexaMarket or the assigned seller has permission to access and republish the supplied product data and images.

Active supplier feeds are fetched automatically about one minute after API startup and then every six hours while the API process is running. Admins can also trigger an immediate fetch. On a free instance that sleeps when idle, the schedule is best-effort and pauses while the process is stopped; it is not a guaranteed always-on polling service. XML/JSON provider adapters and provider-specific authenticated APIs remain follow-on work.
