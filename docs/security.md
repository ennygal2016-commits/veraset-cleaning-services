# Veraset Cleaning Services (Brightnest platform) — security, privacy and compliance controls

This is the register of security and privacy controls: what each control does, where it is
implemented, and how it is verified. It is kept current with the code. If you change a control,
update its row and the test that proves it.

Last reviewed: 2026-11-18 (Phase 21 hardening pass).

---

## 1. Controls register

### Access control and authentication

| Control | Where it is implemented | How it is verified |
|---|---|---|
| Typed permission catalogue + role matrix | `src/server/auth/permissions.ts`; roles/permissions in DB (`Role`, `RolePermission`) | `src/server/auth/permissions.test.ts` |
| Every page/action/route checks a permission (`requirePermission`, `requireAnyPermission`, `requirePortal`) | `src/server/auth/current-user.ts`, `src/server/services/portal/scope.ts` | `pnpm audit:endpoints` (CI) — static analysis of all 310 endpoints |
| Area gate for /admin, /account, /staff (login redirect, 2FA pending, 30-min admin idle timeout, audited 403) | `src/middleware.ts`, `src/server/auth/session-policy.ts` | `e2e/auth.spec.ts`, `e2e/admin.spec.ts` |
| Portal row-level scoping (a client only ever sees their own rows) | `src/server/services/portal/scope-where.ts` | `src/server/services/portal/access.int.test.ts` |
| Passwords: argon2id | `src/server/auth/password.ts` | `src/server/auth/password.test.ts` |
| TOTP 2FA (replay-protected) + hashed backup codes; required for Owner/Office/Finance and per person (`User.mfaRequired`) | `src/server/services/auth.ts`, `src/server/auth/session.ts` | `e2e/auth.spec.ts`, `src/server/services/settings/settings.int.test.ts` |
| Sessions in the database, httpOnly + SameSite=Lax + Secure cookies; deactivation ends all sessions | `src/server/auth/session.ts`, `src/server/services/settings/access.ts` | `settings.int.test.ts` |
| Owner lock-out guards (no self-demotion, at least one active owner, locked Owner/portal roles) | `src/lib/settings/access.ts` | `src/lib/settings/settings.test.ts` |
| Rate limits — login (5/15 min per email+IP), 2FA (5/15 min), magic link + password reset (3/15 min), public forms (5/h/IP), booking lookups (600/10 min/IP), booking submit (10/h/IP), booking finalize + calendar file (lookup limiter), gift-card code checks (20/h/IP), chat (5 chats/h, 30 msgs/10 min) | `src/server/auth/limits.ts`, `src/server/services/public-form-limits.ts` | `src/server/auth/rate-limit.test.ts`; limiter presence enforced by `pnpm audit:endpoints` for public endpoints |
| Bot protection on public forms (Turnstile, fails closed in production; honeypot) | `src/server/integrations/turnstile.ts`, `src/server/actions/public-forms.ts` | `e2e/marketing.spec.ts` |

### Input validation, CSRF and request integrity

| Control | Where it is implemented | How it is verified |
|---|---|---|
| Zod validation of every server action and route-handler input | action files in `src/server/actions/*` + shared helpers `src/lib/validation/args.ts`; webhook schemas in `src/server/integrations/webhook-auth.ts` | `pnpm audit:endpoints` (fails CI on any endpoint without validation); `src/lib/security/security.test.ts` |
| CSRF — server actions | Next.js built-in Origin/Host check on every action | framework behaviour |
| CSRF — cookie-authenticated route handlers (`/api/staff/sync`, `/api/staff/photos`, `/api/revalidate`) | `src/server/security/csrf.ts` `assertSameOrigin` (Sec-Fetch-Site / Origin) | `src/server/security/csrf.test.ts`; `pnpm audit:endpoints` fails if a cookie-auth write handler omits it |
| CSRF — Auth.js | Auth.js double-submit CSRF token | framework behaviour |
| Webhook authenticity: Stripe signature, Twilio `X-Twilio-Signature`, Postmark Basic secret, Mailchimp/Brevo shared secret (timing-safe) | `src/server/integrations/stripe.ts`, `src/server/integrations/webhook-auth.ts` | `support.int.test.ts`, `notify.int.test.ts`, `billing.int.test.ts` |
| Capability links: HMAC-signed pay links, unsubscribe links, signed file URLs (5 min), signed dev uploads | `src/server/services/billing/pay-link.ts`, `src/server/services/marketing/consent.ts`, `src/server/integrations/storage.ts` | `billing.int.test.ts`, `marketing.int.test.ts` |
| Upload checks: magic bytes, size limits, private storage keys | `src/server/integrations/uploads.ts`, `src/app/api/staff/upload/route.ts` | `staff-app.int.test.ts` |
| CSV formula-injection protection on every export | `src/lib/csv.ts` | `src/server/services/clients/import-rules.test.ts`, `src/lib/reports/reports.test.ts` |
| Open-redirect protection on `callbackUrl` | `src/server/auth/can.ts` `safeCallbackUrl` | `src/server/auth/can.test.ts` |

### Transport and browser security headers

| Control | Where it is implemented | How it is verified |
|---|---|---|
| CSP with per-request nonce + `'strict-dynamic'` on signed-in apps and auth pages (/admin, /account, /staff, /login, password pages, /pay, /unsubscribe) | `src/lib/security/headers.ts`, `src/middleware.ts` | `src/lib/security/security.test.ts`; live headers checked in `e2e/keyboard.spec.ts` runs |
| CSP (allowlist) on the statically generated marketing site — see *Accepted risks* | same | same |
| HSTS (2 years, preload) in production; X-Frame-Options DENY + `frame-ancestors 'none'`; nosniff; Referrer-Policy; Permissions-Policy (geolocation self only, no camera/mic); COOP | `next.config.ts` `headers()` → `staticSecurityHeaders` | `security.test.ts` |
| API responses: `default-src 'none'` CSP | `next.config.ts` | `security.test.ts` |
| `poweredByHeader: false` | `next.config.ts` | — |

### Data protection

| Control | Where it is implemented | How it is verified |
|---|---|---|
| Field-level AES-256-GCM encryption (access/alarm codes, access notes, staff SIN, bank account, TOTP secrets, QuickBooks tokens, webhook signing secrets) with per-column context | `src/server/crypto.ts`, `*Enc` columns in `prisma/schema/*` | `src/server/crypto.test.ts`; `src/server/security/encryption.test.ts` fails if a sensitive column isn't `*Enc` |
| Decryption confined to audited reveal paths and server-to-server integrations | `clients/contacts.ts` (revealAccess), `staff/profile.ts` (revealSensitive), `staff-app/field.ts` (job day only), `auth.ts`, `accounting/qbo-connection.ts`, `notify/webhooks-out.ts` | `encryption.test.ts` (allow-list of files that may call `decrypt`) |
| Reveal = permission + `REVEAL` audit entry; values never logged | same files | `clients.int.test.ts`, `staff-app.int.test.ts`; `encryption.test.ts` (no `console.*` with secrets) |
| Client bundles never import server code, env or the cipher; `src/lib` stays server-free | — | `encryption.test.ts` |
| Audit log redacts `*Enc`, hashes, tokens, passwords | `src/server/services/audit.ts` `redact` | `src/server/services/audit.test.ts` |
| Audit log is append-only (DB trigger refuses UPDATE/DELETE; deletes only via the retention job's explicit opt-in) | migration `prisma/migrations/20261119100000_settings_audit` | `settings.int.test.ts` |
| Sensitive file downloads audited (`EXPORT` with IP): staff documents, client files, job files, pay statements; all CSV/PDF exports | `auditDownload` in `src/server/services/audit.ts`; export routes | `pnpm audit:endpoints` (export/file routes must audit) |
| Error reports scrubbed of PII (emails, phones, postal codes, cards, SINs, tokens, capability URLs; no bodies/cookies/headers; user id only) | `src/lib/security/scrub.ts`, `src/server/observability/sentry.ts`, `src/instrumentation.ts`, worker | `src/lib/security/scrub.test.ts` |
| No secrets in the repository; env validated at start-up | `src/env.ts`; `scripts/scan-secrets.mjs`; gitleaks in CI | `pnpm scan:secrets`, CI `secrets` job |

### Privacy (PIPEDA) and anti-spam (CASL)

| Control | Where it is implemented | How it is verified |
|---|---|---|
| Privacy policy (ten PIPEDA principles, processors and cross-border disclosure, retention, rights, OPC) | CMS page `privacy` (`prisma/seed/pages.ts` `PRIVACY_BLOCKS`) at `/privacy` | `e2e/seo.spec.ts` (served, indexed); content review by counsel — see *Open items* |
| Consent records with source, wording, IP, user agent, timestamp | `ConsentRecord` (`prisma/schema/comms.prisma`), `src/server/services/marketing/consent.ts` | `marketing.int.test.ts` |
| Data access/export and deletion requests (client self-service + office workflow, anonymisation) | `src/server/services/clients/privacy*.ts`, portal Profile → Your data | `clients.int.test.ts`, `e2e/portal.spec.ts` |
| Data retention (job photos 12 months, message log 24 months, webhook payloads 90 days, unfinished bookings 12 months, anonymous chats 24 months, audit log 7 years; expired sessions/tokens) — configurable in Settings → Policies, nightly worker job | `src/lib/privacy/retention.ts`, `src/server/services/privacy/retention.ts`, worker `privacy.retention` 03:30 Toronto | `src/lib/privacy/retention.test.ts`, `src/server/services/privacy/retention.int.test.ts` |
| CASL: marketing email only with consent; unsubscribe link + RFC 8058 one-click in every marketing email; mailing address; opt-out honoured mid-send | `src/server/services/marketing/campaigns.ts`, `consent.ts`, `/unsubscribe/[token]`, `/api/unsubscribe/[token]` | `marketing.int.test.ts`, `e2e/marketing-admin.spec.ts` |
| CASL: commercial notifications (Google review request) carry unsubscribe + mailing address and are suppressed after opt-out | `commercial` flag in `src/lib/notify-events.ts`; `src/server/services/notify/engine.ts` | `src/server/services/notify/casl.int.test.ts` |
| SMS STOP/START/HELP (incl. French), suppression on every outbound SMS | `src/lib/support.ts`, `src/server/services/support/inbound.ts`, `src/server/integrations/sms.ts` | `support.int.test.ts` |
| Analytics only after cookie consent | `src/lib/consent.ts`, `src/components/marketing/consent.tsx` | `e2e/marketing.spec.ts` |

### Data residency

| Control | Where it is implemented | How it is verified |
|---|---|---|
| Production deployments must declare Canadian regions for PostgreSQL, Redis and S3; the app refuses to start otherwise | `src/lib/security/residency.ts`, `src/env.ts` (`DEPLOY_ENV=production`) | `security.test.ts`; `pnpm check:residency <env file>` (CI checks the template) |
| Deployment template: RDS/ElastiCache/S3 in `ca-central-1`, S3 SSE + Block Public Access | `deploy/production.env.example` | CI `check` job |
| File storage private, SSE-AES256, short-lived signed URLs | `src/server/integrations/storage.ts` | `staff-app.int.test.ts` |

### Supply chain and CI

| Control | Where it is implemented | How it is verified |
|---|---|---|
| Dependency audit gate (fails on unaccepted high/critical; accepted items documented with expiry) | `scripts/audit-deps.mjs`; overrides in `package.json` | CI `check` job |
| Secret scanning (working tree + full history) | `scripts/scan-secrets.mjs`, `.gitleaks.toml`, CI `secrets` job | CI |
| Endpoint audit (validation, auth, audit, CSRF) | `scripts/audit-endpoints.ts` | CI `check` job |
| Accessibility (axe WCAG 2.1 AA on every public, portal and staff page at 1440 and 390 px; keyboard-only booking, kanban, dispatch) | `e2e/a11y-pages.spec.ts`, `e2e/a11y.spec.ts`, `e2e/keyboard.spec.ts`, `e2e/crm.spec.ts` | CI `e2e-a11y` job |
| Performance budgets (Lighthouse mobile ≥ 90, LCP < 2.5 s, CLS < 0.1, TBT < 300 ms) | `lighthouserc.json` | CI `lighthouse` job |
| Admin latency budget (p95 < 500 ms on seed data) | `scripts/perf-admin.ts` | CI `perf` job |

---

## 2. OWASP Top 10 (2021) review

| Risk | Status | Notes |
|---|---|---|
| **A01 Broken access control** | Mitigated | Deny by default: middleware area gates + per-page/action `requirePermission`; portal queries always built from the session's `PortalScope` (never by id alone); cleaners see only published visits; IDs are UUIDs. `pnpm audit:endpoints` proves every endpoint has a guard. Denials are audited. |
| **A02 Cryptographic failures** | Mitigated | TLS everywhere (HSTS preload, `upgrade-insecure-requests`); AES-256-GCM with random IV per value and per-column AAD context; argon2id passwords; reset/magic-link/chat tokens stored as SHA-256 only; S3 SSE. Key from `ENCRYPTION_KEY` (32 bytes, validated). *Key rotation is a manual re-encrypt today — see Open items.* |
| **A03 Injection** | Mitigated | Prisma parameterised queries; raw SQL only via tagged templates (`$queryRaw\`…\``) with typed parameters; zod on every input; React escapes output; JSON-LD serialised with `<` escaped; CSV formula injection neutralised; email/SMS templates render variables as text. |
| **A04 Insecure design** | Mitigated | Business rules in pure tested modules (pricing, payroll, scheduling, billing, retention); idempotency keys on payments/bookings/webhooks; advisory locks on per-day booking and per-client invoicing; state machine for job status; money as integer cents. |
| **A05 Security misconfiguration** | Mitigated | Security headers on every response; env validated at start-up; production refuses console email, missing S3, unsigned webhooks and non-Canadian data stores; `/dev` pages only in development; no default credentials (seed password only in dev). |
| **A06 Vulnerable components** | Mitigated with accepted items | `pnpm audit:deps` gate; nodemailer 10.6, Sentry 10 and overrides for postcss/glob/deepmerge-ts patched 28 of 32 advisories. Remaining: zod 3 inside Serwist's build tooling (high, build-time only, accepted until 2027-03-31) and three moderates in build/lint tooling (glob, minimatch). |
| **A07 Identification and authentication failures** | Mitigated | Rate-limited login/2FA/reset; no account enumeration; TOTP replay protection; 30-minute admin idle timeout; sessions revocable in the DB; 2FA mandatory for privileged roles; invites expire in 7 days. |
| **A08 Software and data integrity failures** | Mitigated | Signed webhooks with de-duplication (`WebhookEvent`, `SyncOp`, `TicketMessage.externalId`); lockfile with `--frozen-lockfile` in CI; outgoing webhooks HMAC-signed; append-only audit log. |
| **A09 Logging and monitoring failures** | Mitigated | `logAudit` on every create/update/delete, reveal, export, login, denial; audit viewer with diff + CSV; Sentry (scrubbed) for server, actions and worker failures; delivery status for every notification. |
| **A10 SSRF** | Mitigated | The server only calls fixed provider hosts (Stripe, Twilio, Postmark, Google, Intuit, Mailchimp/Brevo). The one user-influenced fetch, Twilio MMS media, is limited to `https://` URLs from a signature-verified Twilio webhook and only with Twilio credentials. Outgoing webhook URLs are entered by Owners (`settings.manage`) only. |

---

## 3. Accepted risks and trade-offs

1. **Marketing-site CSP allows inline scripts.** The public pages are statically generated with ISR
   so they meet the Lighthouse mobile budget, and a per-request nonce can't be embedded in a cached
   page. Mitigations: script sources limited to our origin and four named providers;
   `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`. These
   pages show no session data and their content comes from the CMS, which is escaped by React.
   All signed-in and auth pages use the strict nonce policy.
2. **`style-src 'unsafe-inline'`** everywhere. React style attributes, Recharts and Radix
   positioning need it. Styles can't run script.
3. **zod 3 in `@serwist/next` / `@serwist/build`** (GHSA-mrhx-c7xc-m3w5). It only validates our own
   service-worker build options at build time, never request data. Re-check by 2027-03-31.
4. **`next-auth@5.0.0-beta.32` declares a peer range of nodemailer 7–8; we run 10.6** to clear
   nine nodemailer advisories. Magic-link sign-in is covered by `e2e/auth.spec.ts`. Remove this
   note once Auth.js widens its peer range.
5. **Webhooks without configured secrets are accepted outside production** (local simulation).
   Production refuses them.

## 4. Performance and SEO hardening (Phase 21)

- Stripe.js loads only on payment steps (`@stripe/stripe-js/pure` in `src/lib/stripe-client.ts`);
  links to `/book` don't prefetch the booking wizard. Script on marketing pages went from about
  530 KB to about 141 KB.
- CMS images use the Next.js image optimiser (AVIF/WebP, responsive sizes, stored dimensions,
  long cache); fonts are self-hosted Latin subsets, 3 + 2 weights, `display: swap`.
- Dispatch board: the Intl formatter is built once per process, and jobs are grouped by day once
  per request. Week board p95 went from 553 ms to 27 ms on seed data. New indexes in
  `20261120100000_hardening_indexes`: job drafts, retention sweeps, inbox ordering, expired
  sessions.
- Admin p95 (`pnpm perf:admin`, 15 runs, seed data): all 13 main loaders under 125 ms.
- SEO: valid JSON-LD on every sitemap URL (fixed an invented schema.org type), one title,
  description and self canonical per page (in `<head>` on the static build), legacy URL redirects,
  capability links disallowed in `robots.txt`.
- Lighthouse (local, mobile, simulated throttling, host CPU benchmark about 1,000, which is slower
  than CI runners): accessibility 1.0 on all four URLs, SEO 1.0 (`/book` is disallowed in
  robots.txt on purpose and exempted), best practices 0.91–1.0. Performance:
  - service page 0.87–0.88 (LCP 3.1 s, TBT 263 ms)
  - home 0.70–0.82 (LCP 3.2 s, TBT 437 ms)
  - city page 0.79–0.83 (LCP 3.5 s, TBT 444 ms)
  - `/book` 0.74–0.77 (LCP 3.5 s, TBT 614 ms)

  **This does not yet meet the 0.9 / LCP 2.5 s budget on this machine.** The CI `lighthouse` job
  enforces the budget on GitHub's runners. The largest remaining cost is LCP render delay on the
  hero heading (web-font swap + hydration) and the booking wizard's own bundle on `/book`.

## 5. Open items (owner action needed)

- **Hosting not chosen yet.** `deploy/production.env.example` and the start-up residency check
  enforce Canadian regions, but the actual RDS/ElastiCache/S3 resources, backups and
  infrastructure-as-code still need to be created in `ca-central-1`.
- **Privacy policy legal review.** The draft carries a "Draft for legal review" callout and names
  a Privacy Officer role and processors; confirm with counsel before launch.
- **Encryption key rotation.** Payloads are versioned (`v1.`); add a re-encrypt job before the
  first rotation.
- **Sentry region.** Events are scrubbed, but a SaaS Sentry stores them outside Canada. Self-host
  in `ca-central-1` if error data must stay in Canada too.
- **Browser error reporting.** Only server, action and worker errors are reported; there is no
  client SDK, to keep the marketing bundle small.
