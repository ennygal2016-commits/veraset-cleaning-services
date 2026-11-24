/**
 * Endpoint security audit (Phase 21). Lists every server action ("use server" exports) and route
 * handler (GET/POST/… in app/**\/route.ts) and checks, following calls into src/ transitively:
 *
 *   validation — input parsed by zod (.parse / .safeParse) or the endpoint takes no client input
 *   auth       — a permission/session guard, or (public endpoints) a signature / token / rate limit
 *   audit      — mutations reach logAudit() (directly or through the service they call)
 *
 * Public and read-only endpoints are declared in POLICY below with the control that replaces a
 * permission check; anything not listed must have all three. Exit code 1 when something is missing.
 *
 *   pnpm audit:endpoints            table of findings only
 *   pnpm audit:endpoints --all      every endpoint with its markers
 */
import path from "node:path";

import ts from "typescript";

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "src") + path.sep;
const MAX_DEPTH = 8;

const AUTH = new Set([
  "requirePermission",
  "requireAnyPermission",
  "requireUser",
  "requirePortal",
  "getCurrentUser",
  "currentStaff",
  "requireStaffApp",
  "requireStaffAppUser",
]);
const PUBLIC_CONTROL = new Set([
  "verifyWebhook",
  "verifyTwilioSignature",
  "verifySignature",
  "verifyPayToken",
  "verifyUnsubscribeToken",
  "verifyInternalRevalidateToken",
  "verifyLocalSignature",
  "verifyLocalUploadSignature",
  "verifyTurnstile",
  "consume",
  "isResetTokenValid",
  "verifyPassword",
  "assertSameOrigin",
  "secretMatches",
  "verifyBasicSecret",
  "verifyTwilioRequest",
]);
const AUDIT = new Set(["logAudit"]);
/** Wrappers around guards (deny(), requestContext-only helpers) whose audit rows are denials, not changes. */
const GUARD_HELPERS = new Set([
  "deny",
  "editor",
  "scheduler",
  "jobEditor",
  "hr",
  "quality",
  "app",
  "manage",
  "schedulerFor",
  "requireSupport",
  "requireInventory",
]);
const VALIDATE = new Set(["safeParse", "parse", "parseAsync", "safeParseAsync"]);
const NOT_ZOD_RECEIVERS = new Set(["JSON", "Date", "Number", "URL", "path", "qs"]);

type Kind = "public" | "read" | "webhook" | "external";
/**
 * Endpoints whose control is not a permission check (or that never change data). Every entry
 * states why; the script still requires the listed control to be present.
 */
const POLICY: Record<string, { kind: Kind; why: string; control?: string[] }> = {
  // Auth flow — these ARE the sign-in; each names the function that enforces it.
  "src/server/auth/actions.ts#loginAction": {
    kind: "public",
    why: "sign-in; loginLimiter per email+IP",
  },
  "src/server/auth/actions.ts#requestMagicLinkAction": {
    kind: "public",
    why: "emailLimiter; same answer for unknown emails",
  },
  "src/server/auth/actions.ts#forgotPasswordAction": {
    kind: "public",
    why: "emailLimiter; no account enumeration",
  },
  "src/server/auth/actions.ts#resetPasswordAction": {
    kind: "public",
    why: "single-use hashed reset token",
    control: ["resetPassword"],
  },
  "src/server/auth/actions.ts#verifyMfaAction": {
    kind: "public",
    why: "pending-2FA session + mfaLimiter",
    control: ["verifySecondFactor"],
  },
  "src/server/auth/actions.ts#confirmEnrolmentAction": {
    kind: "public",
    why: "pending-2FA session + mfaLimiter",
    control: ["confirmTotpEnrolment"],
  },
  "src/server/auth/actions.ts#logoutAction": {
    kind: "public",
    why: "ends the caller's own session",
    control: ["deleteSessionByToken"],
  },
  "src/app/api/auth/[...nextauth]/route.ts#GET": {
    kind: "external",
    why: "Auth.js handler (its own CSRF token + signed state)",
  },
  "src/app/api/auth/[...nextauth]/route.ts#POST": {
    kind: "external",
    why: "Auth.js handler (its own CSRF token + signed state)",
  },
  "src/app/login/continue/route.ts#GET": {
    kind: "public",
    why: "finishes a magic-link sign-in for the caller's own session",
    control: ["getCurrentSession"],
  },
  "src/app/api/support/chat/route.ts#GET": {
    kind: "public",
    why: "chat poll: only the visitor's own chat token (sha256 lookup)",
    control: ["pollChat"],
  },
  // Public website: rate-limited (and Turnstile for forms)
  "src/server/actions/public-forms.ts#*": {
    kind: "public",
    why: "honeypot + 5/h/IP limit + Turnstile",
  },
  "src/server/actions/booking.ts#*": {
    kind: "public",
    why: "online booking; bookLookup/bookSubmit limiters per IP",
  },
  "src/server/actions/gift-cards.ts#*": {
    kind: "public",
    why: "gift card purchase; form limiter + Turnstile",
  },
  "src/server/actions/pay-link.ts#*": { kind: "public", why: "HMAC pay-link token" },
  "src/app/api/support/chat/route.ts#POST": {
    kind: "public",
    why: "website chat; chat limiters + per-chat token",
  },
  "src/app/api/unsubscribe/[token]/route.ts#POST": {
    kind: "public",
    why: "HMAC unsubscribe token (RFC 8058 one-click)",
  },
  "src/app/pay/[token]/pdf/route.ts#GET": { kind: "public", why: "HMAC pay-link token" },
  "src/app/(marketing)/book/confirmation/ics/route.ts#GET": {
    kind: "public",
    why: "booking key (unguessable) + lookup limiter — calendar file only",
  },
  "src/app/media/[id]/route.ts#GET": { kind: "read", why: "public website images" },
  "src/app/api/health/route.ts#GET": { kind: "read", why: "health probe, no data" },
  "src/app/staff.webmanifest/route.ts#GET": { kind: "read", why: "PWA manifest" },
  "src/app/icons/staff/[size]/route.tsx#GET": { kind: "read", why: "PWA icons" },
  "src/app/api/files/route.ts#GET": {
    kind: "public",
    why: "dev-only HMAC-signed file URL (S3 presign in production)",
  },
  "src/app/api/staff/upload/route.ts#PUT": {
    kind: "public",
    why: "dev-only HMAC-signed upload URL",
  },
  "src/app/api/staff/upload/route.ts#POST": {
    kind: "public",
    why: "dev-only HMAC-signed upload URL",
  },
  "src/app/api/revalidate/route.ts#POST": {
    kind: "public",
    why: "cms.edit or internal HMAC token",
  },
  // Webhooks: provider signature or shared secret
  "src/app/api/webhooks/stripe/route.ts#POST": { kind: "webhook", why: "Stripe signature" },
  "src/app/api/webhooks/twilio/sms/route.ts#POST": { kind: "webhook", why: "X-Twilio-Signature" },
  "src/app/api/webhooks/twilio/status/route.ts#POST": {
    kind: "webhook",
    why: "X-Twilio-Signature",
  },
  "src/app/api/webhooks/postmark/inbound/route.ts#POST": {
    kind: "webhook",
    why: "Basic auth secret",
  },
  "src/app/api/webhooks/postmark/events/route.ts#POST": {
    kind: "webhook",
    why: "Basic auth secret",
  },
  "src/app/api/webhooks/marketing/[provider]/route.ts#POST": {
    kind: "webhook",
    why: "shared secret",
  },
  "src/app/api/webhooks/marketing/[provider]/route.ts#GET": {
    kind: "read",
    why: "Mailchimp URL validation ping (returns { ok: true }, reads nothing)",
  },
  "src/app/api/integrations/quickbooks/callback/route.ts#GET": {
    kind: "webhook",
    why: "OAuth state cookie + settings.manage",
  },
};

/** Server actions that only read (no audit needed). */
const READ_ACTION =
  /^(get|list|load|check|search|quote|slots|simulate|read|fetch|preview|count|find|suggest|lookup|poll|render|test)/i;
/** Route GETs that hand out personal data in bulk/files and must leave an EXPORT audit row. */
const EXPORT_GET =
  /(\/export\/|\/documents\/|\/clients\/\[id\]\/files|\/jobs\/\[id\]\/files|timesheets\/.*statements)/;
/** Actions that only read or compute (names don't say so). */
const READ_ONLY = new Set([
  "admin-booking.ts#adminQuoteAction",
  "admin-booking.ts#adminSlotsAction",
  "admin-booking.ts#bookingSheetSetupAction",
  "admin-booking.ts#clientContextAction",
  "admin.ts#liveJobsAction",
  "admin.ts#notificationsAction",
  "clients.ts#duplicatesAction",
  "clients.ts#importDryRunAction",
  "portal-bookings.ts#changeTermsAction",
  "portal-bookings.ts#rescheduleOptionsAction",
  "schedule.ts#autoAssignPreviewAction",
  "portal-account.ts#cardSetupIntentAction",
  "portal-account.ts#payInvoiceIntentAction",
]);
/** Mutations that don't need an audit row, and why. */
const NO_AUDIT: Record<string, string> = {
  "admin.ts#markNotificationsReadAction": "the user's own bell state",
  "portal-bookings.ts#setLocationAction": "location-switcher cookie (the user's own view)",
  "staff-app.ts#pushSubscribeAction": "the user's own device subscription",
  "staff-app.ts#pushUnsubscribeAction": "the user's own device subscription",
  "staff-app.ts#replyToStaffAction": "the StaffMessage row is the record",
  "staff-app.ts#sendToOfficeAction": "the StaffMessage row is the record",
  "marketing-growth.ts#sendTestCampaignAction": "test email to the signed-in user only",
  "notifications.ts#sendTestAction": "test message to the signed-in user only",
  "api/staff/photos/route.ts#POST":
    "presigned upload URL only; the JobPhoto row is created by the audited sync op",
};

type Facts = {
  validate: boolean;
  auth: boolean;
  publicControl: boolean;
  audit: boolean;
  calls: Set<string>;
};

const configPath = ts.findConfigFile(ROOT, ts.sys.fileExists, "tsconfig.json")!;
const parsed = ts.parseJsonConfigFileContent(
  ts.readConfigFile(configPath, ts.sys.readFile).config,
  ts.sys,
  ROOT,
);
const program = ts.createProgram(parsed.fileNames, parsed.options);
const checker = program.getTypeChecker();
const memo = new Map<ts.Node, Facts>();

function calleeName(expr: ts.LeftHandSideExpression): { name: string; receiver?: string } | null {
  if (ts.isIdentifier(expr)) return { name: expr.text };
  if (ts.isPropertyAccessExpression(expr))
    return {
      name: expr.name.text,
      receiver: ts.isIdentifier(expr.expression) ? expr.expression.text : undefined,
    };
  return null;
}

function declarationBody(sym: ts.Symbol | undefined): ts.Node | null {
  if (!sym) return null;
  if (sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
  for (const d of sym.declarations ?? []) {
    if (!d.getSourceFile().fileName.replace(/\//g, path.sep).startsWith(SRC)) continue;
    if (ts.isFunctionDeclaration(d) || ts.isMethodDeclaration(d)) return d.body ?? null;
    if (ts.isVariableDeclaration(d) && d.initializer) {
      // const x = cache(async () => …) / const x = async () => …
      let init: ts.Expression = d.initializer;
      if (ts.isCallExpression(init) && init.arguments[0]) init = init.arguments[0];
      if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) return init.body;
    }
  }
  return null;
}

function factsOf(node: ts.Node, depth = 0, seen = new Set<ts.Node>()): Facts {
  const cached = memo.get(node);
  if (cached) return cached;
  const f: Facts = {
    validate: false,
    auth: false,
    publicControl: false,
    audit: false,
    calls: new Set(),
  };
  if (seen.has(node) || depth > MAX_DEPTH) return f;
  seen.add(node);
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n)) {
      const c = calleeName(n.expression);
      if (c) {
        f.calls.add(c.name);
        if (AUTH.has(c.name)) f.auth = true;
        if (PUBLIC_CONTROL.has(c.name)) f.publicControl = true;
        if (AUDIT.has(c.name)) f.audit = true;
        if (VALIDATE.has(c.name) && !(c.receiver && NOT_ZOD_RECEIVERS.has(c.receiver)))
          f.validate = true;
        const body = declarationBody(
          checker.getSymbolAtLocation(
            ts.isPropertyAccessExpression(n.expression) ? n.expression.name : n.expression,
          ),
        );
        if (body) {
          const sub = factsOf(body, depth + 1, seen);
          f.validate ||= sub.validate;
          f.auth ||= sub.auth;
          f.publicControl ||= sub.publicControl;
          // Guards audit their own denials; that isn't the mutation's audit entry.
          if (!AUTH.has(c.name) && !PUBLIC_CONTROL.has(c.name) && !GUARD_HELPERS.has(c.name))
            f.audit ||= sub.audit;
          for (const x of sub.calls) f.calls.add(x);
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  if (depth === 0) memo.set(node, f);
  return f;
}

type Entry = {
  id: string;
  file: string;
  name: string;
  kind: "action" | "route";
  method?: string;
  node: ts.Node;
  params: number;
};
const entries: Entry[] = [];
const rel = (f: string) => path.relative(ROOT, f).replace(/\\/g, "/");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

for (const sf of program.getSourceFiles()) {
  const file = sf.fileName.replace(/\//g, path.sep);
  if (!file.startsWith(SRC) || /\.test\.tsx?$/.test(file)) continue;
  const isAction =
    sf.statements[0] &&
    ts.isExpressionStatement(sf.statements[0]) &&
    ts.isStringLiteral(sf.statements[0].expression) &&
    sf.statements[0].expression.text === "use server";
  const isRoute = /[\\/]app[\\/].*[\\/]route\.tsx?$/.test(file);
  if (!isAction && !isRoute) continue;
  for (const st of sf.statements) {
    const exported =
      ts.canHaveModifiers(st) &&
      ts.getModifiers(st)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!exported) continue;
    const push = (name: string, fn: ts.SignatureDeclaration & { body?: ts.Node }) => {
      if (!fn.body) return;
      if (isRoute && !METHODS.includes(name)) return;
      entries.push({
        id: `${rel(file)}#${name}`,
        file: rel(file),
        name,
        kind: isAction ? "action" : "route",
        method: isRoute ? name : undefined,
        node: fn.body,
        params: fn.parameters.length,
      });
    };
    if (ts.isFunctionDeclaration(st) && st.name) push(st.name.text, st);
    if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer) continue;
        if (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))
          push(d.name.text, d.initializer);
        // export const { GET, POST } = handlers (Auth.js) — covered by POLICY
      }
    if (ts.isVariableStatement(st) && isRoute)
      for (const d of st.declarationList.declarations)
        if (ts.isObjectBindingPattern(d.name))
          for (const el of d.name.elements)
            if (ts.isIdentifier(el.name) && METHODS.includes(el.name.text))
              entries.push({
                id: `${rel(file)}#${el.name.text}`,
                file: rel(file),
                name: el.name.text,
                kind: "route",
                method: el.name.text,
                node: d,
                params: 1,
              });
  }
}

type Finding = { id: string; missing: string[]; note: string };
const findings: Finding[] = [];
const rows: string[] = [];
for (const e of entries.sort((a, b) => a.id.localeCompare(b.id))) {
  const policy = POLICY[e.id] ?? POLICY[`${e.file}#*`];
  const f = factsOf(e.node);
  const short = e.id.replace(/^src\/(server\/actions|app)\//, "");
  const readOnly =
    e.kind === "route"
      ? e.method === "GET" && !EXPORT_GET.test(e.file)
      : READ_ACTION.test(e.name) || READ_ONLY.has(short);
  const needsAudit =
    !readOnly &&
    policy?.kind !== "read" &&
    policy?.kind !== "webhook" &&
    !(policy?.kind === "public" && readOnly);
  const takesInput = e.params > 0;
  const missing: string[] = [];
  if (
    takesInput &&
    !f.validate &&
    policy?.kind !== "read" &&
    policy?.kind !== "external" &&
    e.method !== "GET"
  )
    missing.push("validation");
  if (policy) {
    const ok = policy.control
      ? policy.control.some((c) => f.calls.has(c))
      : f.publicControl || f.auth;
    if (policy.kind !== "read" && policy.kind !== "external" && !ok)
      missing.push(`control (${policy.why})`);
  } else if (!f.auth) missing.push("permission");
  if (needsAudit && !f.audit && !policy && !NO_AUDIT[short]) missing.push("audit");
  // Cookie-authenticated route handlers that change data must refuse cross-site requests.
  if (
    e.kind === "route" &&
    e.method !== "GET" &&
    f.auth &&
    !f.calls.has("assertSameOrigin") &&
    policy?.kind !== "external"
  )
    missing.push("CSRF (assertSameOrigin)");
  if (missing.length) findings.push({ id: e.id, missing, note: policy?.why ?? "" });
  rows.push(
    `${missing.length ? "✗" : "✓"} ${e.id.padEnd(84)} v:${f.validate ? "y" : "-"} a:${f.auth ? "y" : f.publicControl ? "p" : "-"} log:${f.audit ? "y" : needsAudit ? "-" : "n/a"}${policy ? `  [${policy.kind}: ${policy.why}]` : ""}`,
  );
}

if (process.argv.includes("--all")) console.log(rows.join("\n"));
console.log(
  `\n${entries.length} endpoints (${entries.filter((e) => e.kind === "action").length} server actions, ${entries.filter((e) => e.kind === "route").length} route handlers), ${findings.length} with findings`,
);
for (const f of findings) console.log(`  ✗ ${f.id}: missing ${f.missing.join(", ")}`);
process.exit(findings.length ? 1 : 0);
