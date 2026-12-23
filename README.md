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

Admin accounts are not self-registered. Vendor approval is a separate workflow. Passwords use bcrypt hashing. Tokens validate issuer and audience. Email verification and one-time password recovery are implemented. Password reset links are HMAC-hashed in storage, expire after 30 minutes, are single-use and rate-limited, and revoke older access tokens. Login and recovery endpoints have request throttling. Refresh-token rotation, session revocation, and server-side session checks are implemented. Administrator MFA and broader integration tests remain before production readiness. Do not enable live-money operations until administrator MFA is implemented and enforced; do not use real customer data until the remaining controls are complete.


## Administrator multi-factor authentication

Administrator sign-in requires a time-based one-time password (TOTP) from an authenticator app. First-time administrator sign-in requires enrollment before any authenticated administrator API route is available. Ten single-use recovery codes are issued after enrollment and are displayed only once. TOTP secrets are encrypted at rest using AES-256-GCM.

Configure `ADMIN_MFA_ENCRYPTION_KEY` in the API runtime before administrator enrollment. It must be a unique random 32-byte key, represented as 64 hexadecimal characters or base64. Keep it private and back it up securely: losing it makes existing administrator authenticator secrets unreadable. Do not rotate it without a planned MFA re-enrollment procedure. The API migration creates private MFA factor, recovery-code, and verified-session tables; they are not exposed to the Supabase Data API.

