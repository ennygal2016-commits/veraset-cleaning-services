# src/app

Next.js App Router routes only — pages, layouts, route handlers, loading/error states.
Keep files thin: fetch via `src/server/services`, render components from `src/components`.

Planned route groups:

- `(marketing)` — public site: `/`, `/cleaning-services/*`, `/service-areas/*`, `/pricing`, `/book`, …
- `account/` — client portal
- `admin/` — back office
- `staff/` — cleaner PWA
- `api/` — route handlers (health, webhooks, public REST API)
