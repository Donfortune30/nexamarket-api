# NexaMarket API

NestJS API foundation with PostgreSQL and Prisma.

## Local development

1. Use Node.js 20+ and PostgreSQL 15+.
2. Copy .env.example to .env and set DATABASE_URL plus a strong JWT_SECRET.
3. Run npm install.
4. Run npm run prisma:generate.
5. Run npx prisma migrate dev --name init.
6. Run npm run start:dev.

Health endpoint: GET http://localhost:4000/api/v1/health.

## Security

This scaffold does not yet process live payments. Never commit secrets or store raw card data. API authorization, webhook signature verification, idempotency, inventory reservation, audit logging and automated tests are required before production transactions.
