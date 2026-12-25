# NexaMarket API

NestJS + PostgreSQL + Prisma API.

## Local setup
1. Node.js 20+ and PostgreSQL 15+.
2. Copy .env.example to .env and set DATABASE_URL and a random JWT_SECRET of at least 32 characters.
3. Run npm install.
4. Run npm run prisma:generate.
5. Run npx prisma migrate dev --name init.
6. Run npm run start:dev.

## Authentication endpoints
- POST /api/v1/auth/register — creates a CUSTOMER account only.
- POST /api/v1/auth/login — returns a 15-minute bearer access token.
- GET /api/v1/auth/me — requires a valid bearer token.

Admin accounts are not self-registered. Vendor approval is a separate workflow. Passwords use bcrypt hashing. Tokens validate issuer and audience. Email verification and one-time password recovery are implemented. Password reset links are HMAC-hashed in storage, expire after 30 minutes, are single-use and rate-limited, and revoke older access tokens. Login and recovery endpoints have request throttling. Refresh-token rotation, session revocation, and server-side session checks are implemented. Administrator MFA is implemented and enforced on authenticated administrator API requests. Production readiness still depends on completing business configuration and controlled payment/refund/payout verification. Do not enable live-money operations until the business has explicitly approved launch.


## Administrator multi-factor authentication

Administrator sign-in requires a time-based one-time password (TOTP) from an authenticator app. First-time administrator sign-in requires enrollment before any authenticated administrator API route is available. Ten single-use recovery codes are issued after enrollment and are displayed only once. TOTP secrets are encrypted at rest using AES-256-GCM.

Configure `ADMIN_MFA_ENCRYPTION_KEY` in the API runtime before administrator enrollment. It must be a unique random 32-byte key, represented as 64 hexadecimal characters or base64. Keep it private and back it up securely: losing it makes existing administrator authenticator secrets unreadable. Do not rotate it without a planned MFA re-enrollment procedure. The API migration creates private MFA factor, recovery-code, and verified-session tables; they are not exposed to the Supabase Data API.



## Paystack mode and safe testing

- `PAYSTACK_MODE` defaults to `test`. The API accepts only an `sk_test_` secret in test mode.
- Use the Paystack test dashboard and test credentials for sandbox verification. No real funds move in test mode.
- Live processing requires an explicit `PAYSTACK_MODE=live` setting and a matching `sk_live_` secret. Do not enable live mode until business configuration, administrator MFA enrollment, and launch checks are complete.
- The API launch-readiness report distinguishes sandbox configuration from live payment readiness. Secret values are never returned by the report.


## Phone number verification

Phone number format and numbering-plan checks use Numverify when `NUMVERIFY_ACCESS_KEY` is configured. Numverify validates number metadata; it does not prove that the customer controls the number. The API therefore sends a separate one-time code through Termii SMS and only marks the number verified after the customer confirms that code.

Configure `TERMII_API_KEY` and an approved `TERMII_SENDER_ID` to enable SMS delivery. `NUMVERIFY_ACCESS_KEY` and `NUMVERIFY_API_URL` are optional; without a Numverify key, the API still enforces strict E.164 formatting. Set `PHONE_OTP_SECRET` to a dedicated random secret, or the API falls back to `JWT_SECRET`. Keep all provider keys on the server and never expose them to the browser or Android client.

Codes expire after 10 minutes, have a 60-second resend cooldown and a maximum of five confirmation attempts. Only a keyed HMAC digest is stored. Phone verification send, failure and success events are recorded in the authentication audit log.
