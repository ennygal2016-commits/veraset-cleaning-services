# src/server

Server-only code. Never import from client components.

- `db/` — Prisma client singleton (and later: encryption middleware, query helpers)
- `auth/` — Auth.js config, session helpers, RBAC (`can(user, 'module.action')`), TOTP
- `services/` — **all business logic** (pricing, scheduling, payroll, invoicing…). Each rule-bearing function has a Vitest test beside it.
- `jobs/` — BullMQ queue definitions and processors (run by `src/worker`)
- `integrations/` — thin clients for Stripe, Twilio, Postmark/Resend, S3, Google Maps, QuickBooks
- `redis.ts` — shared ioredis connection factory

Every server action / route handler: zod-validate input → check permission → call a service → write an audit log entry on create/update/delete.
