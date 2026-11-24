# Veraset Cleaning Services (Brightnest platform)

Website and operations platform for a Toronto/GTA cleaning company: marketing site with online booking, client portal, admin back office and a cleaner PWA — one Next.js 15 app.

- Requirements: [docs/PRD.md](docs/PRD.md)
- Conventions and build progress: [CLAUDE.md](CLAUDE.md)

## Prerequisites

- Node.js 20.18+ (22 LTS recommended)
- pnpm 10 (`npm i -g pnpm`)
- Docker Desktop (Postgres 16 + PostGIS, Redis 7, Mailpit)

## Getting started

```bash
pnpm install
cp .env.example .env          # then set AUTH_SECRET and ENCRYPTION_KEY (openssl rand -base64 32)
pnpm docker:up                # postgres :5432, redis :6379, mailpit :1025 / http://localhost:8025
pnpm db:migrate               # apply migrations
pnpm dev                      # http://localhost:3000
pnpm worker                   # in a second terminal: BullMQ worker
```

Check `http://localhost:3000/api/health` — it returns `200` with `db` and `redis` both `ok`.

## Scripts

| Script                                      | What it does                                                                 |
| ------------------------------------------- | ---------------------------------------------------------------------------- |
| `pnpm dev` / `build` / `start`              | Next.js dev server, production build, production server                      |
| `pnpm lint` / `typecheck` / `format`        | ESLint, `tsc --noEmit`, Prettier                                             |
| `pnpm test` / `test:e2e`                    | Vitest unit tests / Playwright e2e (run `pnpm exec playwright install` once) |
| `pnpm db:migrate` / `db:seed` / `db:studio` | Prisma migrate dev, seed, Studio                                             |
| `pnpm worker`                               | Background worker (BullMQ) with watch mode                                   |
| `pnpm docker:up` / `docker:down`            | Start / stop local infrastructure                                            |
