/**
 * Secret scan (CI + local). Walks the files that would be committed (respects .gitignore's main
 * entries) and fails on anything that looks like a live credential. CI also runs gitleaks over the
 * full git history; this catches the same patterns before a commit exists.
 *
 *   node scripts/scan-secrets.mjs
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = process.env.SCAN_ROOT
  ? path.resolve(process.env.SCAN_ROOT)
  : path.resolve(import.meta.dirname, "..");
const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  ".outbox",
  ".uploads",
  "test-results",
  "playwright-report",
  "coverage",
  ".lighthouseci",
  "out",
  "build",
]);
const SKIP_FILES =
  /(^\.env(?!\.example$)|\.(png|jpe?g|webp|gif|ico|pdf|docx|woff2?|ttf|zip|lock)$|pnpm-lock\.yaml$|public[\\/]sw\.js$)/;

const RULES = [
  ["Stripe live secret key", /\b(sk|rk)_live_[A-Za-z0-9]{16,}/],
  ["Stripe webhook secret", /\bwhsec_[A-Za-z0-9]{24,}/],
  ["AWS access key id", /\b(AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["AWS secret access key", /aws_secret_access_key\s*[=:]\s*["']?[A-Za-z0-9/+=]{40}/i],
  ["Private key", /-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ["Twilio auth token assignment", /TWILIO_AUTH_TOKEN\s*=\s*["']?[a-f0-9]{32}\b/],
  ["Twilio API key", /\bSK[a-f0-9]{32}\b/],
  ["Postmark server token", /POSTMARK_SERVER_TOKEN\s*=\s*["']?[a-f0-9-]{36}/i],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Slack token", /\bxox[abpr]-[A-Za-z0-9-]{10,}/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ["Mailchimp API key", /\b[a-f0-9]{32}-us\d{1,2}\b/],
  ["Brevo API key", /\bxkeysib-[a-f0-9]{64}-[A-Za-z0-9]{16}\b/],
  ["Sentry DSN with key", /https:\/\/[a-f0-9]{32}@o\d+\.ingest\./],
  [
    "Generic assigned secret",
    /\b(ENCRYPTION_KEY|AUTH_SECRET|QBO_CLIENT_SECRET|VAPID_PRIVATE_KEY)\s*=\s*["']?[A-Za-z0-9+/=_-]{24,}/,
  ],
];
// Documented test fixtures (not real credentials).
const ALLOW = [/scripts[\\/]scan-secrets\.mjs$/, /\.test\.tsx?$/];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (!SKIP_FILES.test(name) && st.size < 2_000_000) yield p;
  }
}

const findings = [];
let scanned = 0;
for (const file of walk(ROOT)) {
  scanned++;
  const rel = path.relative(ROOT, file);
  const text = readFileSync(file, "utf8");
  for (const [label, re] of RULES) {
    const m = text.match(re);
    if (m && !ALLOW.some((a) => a.test(rel))) {
      const line = text.slice(0, m.index).split("\n").length;
      findings.push(`${rel}:${line}  ${label}`);
    }
  }
}
console.log(`Scanned ${scanned} files.`);
if (findings.length) {
  console.error(`Possible secrets:\n  ${findings.join("\n  ")}`);
  process.exit(1);
}
console.log("No secrets found.");
