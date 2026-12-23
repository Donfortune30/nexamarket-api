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
