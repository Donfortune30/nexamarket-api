# NexaMarket Webhook Integration Guide

This guide is for systems receiving marketplace events from NexaMarket.

## 1. Create a subscription

In **Admin Console → Marketplace Settings → Nexa API Gateway**:

1. Create a webhook subscription.
2. Enter an HTTPS endpoint on the standard HTTPS port.
3. Select the event types your integration needs.
4. Copy the signing secret when it is shown. It is not retrievable later.
5. Send a test event and confirm your receiver returns a 2xx response.

NexaMarket rejects webhook targets that resolve to private or local IP addresses. Redirects are not followed.

## 2. Event envelope

Every event is a JSON object with this shape:

```json
{
  "id": "unique-event-id",
  "type": "order.paid",
  "createdAt": "2026-12-31T11:00:00.000Z",
  "data": {
    "orderId": "order-id",
    "orderNumber": "NX-..."
  }
}
```

The `data` fields depend on the event type. Treat the envelope's `id` as the idempotency key. A delivery may be repeated after a timeout or non-2xx response; process each event ID only once.

## 3. Supported event types

| Event | When it is emitted |
|---|---|
| `order.created` | A customer order is committed. |
| `order.paid` | A pending order transitions to paid after verified payment. |
| `order.cancelled` | A customer successfully cancels an eligible unpaid order. |
| `order.fulfilment.updated` | A seller changes a fulfilment group's status or tracking details. |
| `product.created` | A seller creates a product listing. |
| `product.updated` | A seller edits a product listing. |
| `product.status_changed` | A seller or administrator archives, restores, publishes or unpublishes a listing. |
| `vendor.approved` | An administrator approves a seller application. |
| `vendor.rejected` | An administrator rejects a seller application. |
| `vendor.status_changed` | An administrator suspends or reinstates a vendor. |
| `webhook.test` | An administrator sends a test event from the Gateway page. |

Events are persisted in a transactional outbox with the corresponding marketplace change. A temporary queue or worker interruption does not discard the committed event.

## 4. Verify the signature

Each request includes:

- `X-Nexa-Event`: event type.
- `X-Nexa-Event-Id`: unique event ID.
- `X-Nexa-Timestamp`: Unix timestamp in seconds.
- `X-Nexa-Signature`: `sha256=<hex digest>`.

The HMAC-SHA256 input is exactly:

```text
timestamp + "." + eventId + "." + rawRequestBody
```

Verify the signature against the raw request bytes before parsing or reserializing the JSON. Example for Node.js:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyNexaWebhook(req, signingSecret) {
  const timestamp = req.headers['x-nexa-timestamp'];
  const eventId = req.headers['x-nexa-event-id'];
  const signature = req.headers['x-nexa-signature'];

  if (typeof timestamp !== 'string' ||
      typeof eventId !== 'string' ||
      typeof signature !== 'string') {
    return false;
  }

  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) ||
      Math.abs(Date.now() / 1000 - sentAt) > 300) {
    return false; // Reject stale requests; adjust the window only if your clock is reliable.
  }

  const rawBody = req.rawBody; // Buffer captured by your HTTP framework before JSON parsing.
  if (!Buffer.isBuffer(rawBody)) return false;

  const expected = createHmac('sha256', signingSecret)
    .update(timestamp + '.' + eventId + '.' + rawBody.toString('utf8'))
    .digest();

  const suppliedHex = signature.replace(/^sha256=/, '');
  if (!/^[a-f0-9]{64}$/i.test(suppliedHex)) return false;

  const supplied = Buffer.from(suppliedHex, 'hex');
  if (supplied.length !== expected.length) return false;

  return timingSafeEqual(expected, supplied);
}
```

After signature verification, store the event ID in your own database with a unique constraint. If the ID has already been processed, return a 2xx response without repeating the business action.

## 5. Delivery and retry behavior

- Return any HTTP 2xx response after the event has been accepted.
- Non-2xx responses and network errors are treated as failed attempts.
- Requests have a 10-second timeout and the response body stored by NexaMarket is limited to 1,000 characters.
- Delivery attempts are bounded to eight. Retry delays use exponential backoff, capped at 15 minutes.
- Failed deliveries can be manually retried from the Gateway page.
- A delivery may be repeated. Receiver-side idempotency is required.

## 6. Operational monitoring

The Gateway page provides:

- API key status, rotation and revocation.
- Webhook subscription status and test events.
- Delivery history, HTTP response codes, attempts and errors.
- Outbox queue counts for pending, processing, failed and recently dispatched events.
- Manual retry for failed outbox dispatches and failed deliveries.

The administrator-only API endpoints are:

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/admin/api-gateway/webhook-deliveries` | Recent endpoint delivery attempts. |
| `GET /api/v1/admin/api-gateway/webhook-outbox/overview` | Outbox health counts. |
| `GET /api/v1/admin/api-gateway/webhook-outbox` | Recent durable events. |
| `POST /api/v1/admin/api-gateway/webhook-outbox/:id/retry` | Retry a failed outbox dispatch. |
| `POST /api/v1/admin/api-gateway/webhook-deliveries/:id/retry` | Retry a failed endpoint delivery. |

These management routes require an authenticated administrator session. Do not expose admin credentials or webhook signing secrets in client-side code or logs.
