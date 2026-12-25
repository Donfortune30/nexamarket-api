# NexaMail

NexaMail is NexaMarket's independently deployable transactional email API. It owns the application-facing send API, persistent queue, retries, message records, status endpoint, webhook event log, and a small admin reporting endpoint. Postal is the SMTP delivery engine.

## Deploy on Render

Create a separate **Web Service** from this repository with root directory `nexamail`, runtime Node, build command `npm install --omit=dev`, start command `npm start`, health check path `/healthz`. Use a persistent PostgreSQL database (Supabase Postgres is supported) and configure:

- `DATABASE_URL` — dedicated NexaMail database connection string
- `POSTAL_BASE_URL` — base URL of the self-hosted Postal server (no trailing slash)
- `POSTAL_SERVER_API_KEY` — Postal server API credential
- `NEXAMAIL_API_KEY` — high-entropy secret shared only with NexaMarket API
- `NEXAMAIL_ADMIN_KEY` — separate high-entropy secret for admin reporting
- `NEXAMAIL_WEBHOOK_SECRET` — separate high-entropy secret for Postal webhook authentication
- `EMAIL_FROM` — authorized sender address on the Postal sending domain
- `EMAIL_FROM_NAME` — optional display name (defaults to NexaMarket)

Do not expose these secrets to browsers or mobile apps. Store them in the Render Environment Variables Manager. Use a dedicated database/schema and a PostgreSQL role limited to NexaMail.

## API

- `POST /v1/messages` — Bearer-authenticated enqueue; accepts `to`, `subject`, and `text` and/or `html`; optional `from`, `tag`, and `Idempotency-Key`.
- `GET /v1/messages/:id` — authenticated message status.
- `GET /admin` — admin-key-protected summary and latest 100 messages (JSON).
- `POST /webhooks/postal/:secret` — Postal event receiver protected by a high-entropy secret URL path. Legacy Postal webhooks send their event payload without a configurable Bearer header; keep this URL private and use HTTPS.
- `GET /healthz` — readiness check.

The queue is persisted in PostgreSQL and retried with exponential backoff (six attempts). Interrupted `sending` rows are recovered after two minutes. Legacy Postal message events are correlated using `message.message_id`; `MessageSent` means Postal reports successful SMTP handoff to the recipient server, while delayed, failed, held and bounce events update their corresponding states. Never interpret Postal acceptance as proof that a message reached the recipient's inbox.

## Important production boundary

This service is not production-ready for real delivery until a persistent Postal host, outbound mail IP, sending domain, SPF, DKIM, DMARC, and webhook configuration are provisioned and tested. Render's application web service is not the SMTP delivery host. Never send OTPs until a controlled recipient confirms delivery and the event lifecycle is verified.


### Admin Console operations

The NexaMarket Admin Console uses the authenticated API proxy for health, paginated message reporting, and retries of failed messages. Configure `NEXAMAIL_ADMIN_KEY` only in the NexaMail service environment and the matching server-side API environment; never expose it to browser code. The retry endpoint accepts failed message IDs only and records an administrative event.
