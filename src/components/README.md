# src/components

React components, grouped by surface. No business logic or DB access here.

- `ui/` — shadcn/ui primitives (Radix). Add with `pnpm dlx shadcn@latest add <name>`.
- `marketing/` — public site sections (hero, service grid, quote form, footer…)
- `portal/` — client portal (/account)
- `admin/` — back office (sidebar, tables, status chips, calendar…)
- `staff/` — cleaner PWA (job cards, checklists, check-in buttons)

Shared, surface-agnostic pieces go in `ui/`. Keep files under ~300 lines.
