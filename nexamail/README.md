# NexaMail

NexaMail is NexaMarket's independently deployable transactional email API. It owns the application-facing send API, persistent queue, retries, message records, status endpoint, webhook event log, and a small admin reporting endpoint. Brevo is the primary transactional email delivery provider; Postal remains an optional fallback when Brevo is not configured.

## Deploy on Render

Create a separate **Web Service** from this repository with root directory `nexamail`, runtime Node, build command `npm install --omit=dev`, start command `npm start`, health check path `/healthz`. Use a persistent PostgreSQL database (Supabase Postgres is supported) and configure:

- `DATABASE_URL` — dedicated NexaMail database connection string
- `BREVO_API_KEY` — Brevo API v3 key (primary transport). Configure this on NexaMail only.
- `POSTAL_BASE_URL` and `POSTAL_SERVER_API_KEY` — optional legacy Postal fallback
- `NEXAMAIL_API_KEY` — high-entropy secret shared only with NexaMarket API
- `NEXAMAIL_ADMIN_KEY` — separate high-entropy secret for admin reporting
- `NEXAMAIL_WEBHOOK_SECRET` — separate high-entropy secret for Postal webhook authentication
- `EMAIL_FROM` — sender address registered and verified in Brevo (a free mailbox can be verified, but cannot be domain-authenticated)
- `EMAIL_FROM_NAME` — optional display name (defaults to NexaMarket)

Do not expose these secrets to browsers or mobile apps. Store them in the Render Environment Variables Manager. Use a dedicated database/schema and a PostgreSQL role limited to NexaMail.

## API

- `POST /v1/messages` — Bearer-authenticated enqueue; accepts `to`, `subject`, and `text` and/or `html`; optional `from`, `tag`, and `Idempotency-Key`.
- `GET /v1/messages/:id` — authenticated message status.
- `GET /admin` — admin-key-protected summary and latest 100 messages (JSON).
- - `GET /healthz` — readiness check.

The queue is persisted in PostgreSQL and retried with exponential backoff (six attempts). Interrupted `sending` rows are recovered after two minutes. Brevo acceptance means the provider accepted the request, not that the recipient received it. Provider response IDs are stored for audit. The queue retries failed submissions with exponential backoff.

## Important production boundary

This service is not production-ready for real delivery until a persistent Postal host, outbound mail IP, sending domain, SPF, DKIM, DMARC, and webhook configuration are provisioned and tested. Render's application web service is not the SMTP delivery host. Never send OTPs until a controlled recipient confirms delivery and the event lifecycle is verified.


### Admin Console operations

The NexaMarket Admin Console uses the authenticated API proxy for health, paginated message reporting, and retries of failed messages. Configure `NEXAMAIL_ADMIN_KEY` only in the NexaMail service environment and the matching server-side API environment; never expose it to browser code. The retry endpoint accepts failed message IDs only and records an administrative event.
