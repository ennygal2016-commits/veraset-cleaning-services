/**
 * PII scrubbing for error reports (Sentry) and any log line we ship off the box (pure, tested).
 * Removes request bodies, cookies and auth headers, keeps only the user id, and masks personal
 * data inside messages, stack frames' vars and breadcrumbs: emails, phone numbers, postal codes,
 * card numbers, SINs, bearer tokens and API keys. Keys that look secret are dropped outright.
 */
const PATTERNS: [RegExp, string][] = [
  // Capability URLs: the path segment is the credential.
  [/\/(pay|unsubscribe|api\/unsubscribe)\/[^/?#\s"']+/g, "/$1/[token]"],
  [/\b(sk|pk|rk)_(test|live)_[A-Za-z0-9]{8,}\b/g, "[stripe-key]"],
  [/\b(whsec|pi|pm|seti|cus|ch|re)_[A-Za-z0-9]{10,}\b/g, "[stripe-id]"],
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [token]"],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[jwt]"],
  [/\bv1\.[A-Za-z0-9+/=]{16,}/g, "[ciphertext]"],
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]"],
  [/\b(?:\d[ -]?){13,19}\b/g, "[card]"],
  [/\b\d{3}[ -]?\d{3}[ -]?\d{3}\b/g, "[sin]"],
  [/(?:\+?1[ .-]?)?\(?\b\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}\b/g, "[phone]"],
  [/\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d\b/gi, "[postal]"],
];
const SECRET_KEY =
  /(pass(word)?|secret|token|authorization|cookie|session|Enc$|Hash$|sin$|bank|accessCode|alarmCode|accessNotes|api[-_]?key|signature|otp|totp|code$)/i;

export function scrubText(s: string): string {
  let out = s;
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  return out;
}

/** Deep copy with secret-looking keys removed and every string masked. */
export function scrubValue(v: unknown, depth = 0): unknown {
  if (depth > 8 || v === null || v === undefined) return v;
  if (typeof v === "string") return scrubText(v);
  if (Array.isArray(v)) return v.map((x) => scrubValue(x, depth + 1));
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>))
      out[k] = SECRET_KEY.test(k) ? "[redacted]" : scrubValue(x, depth + 1);
    return out;
  }
  return v;
}

type SentryLikeEvent = {
  message?: string;
  user?: { id?: string | number; [k: string]: unknown };
  request?: {
    url?: string;
    headers?: Record<string, string>;
    cookies?: unknown;
    data?: unknown;
    query_string?: unknown;
    env?: unknown;
  };
  exception?: {
    values?: { value?: string; stacktrace?: { frames?: { vars?: Record<string, unknown> }[] } }[];
  };
  breadcrumbs?: { message?: string; data?: unknown }[];
  extra?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
  tags?: Record<string, unknown>;
};

/** Sentry beforeSend: returns the same event shape with PII removed. */
export function scrubEvent<E extends SentryLikeEvent>(event: E): E {
  const e = { ...event };
  if (e.message) e.message = scrubText(e.message);
  if (e.user) e.user = e.user.id !== undefined ? { id: e.user.id } : undefined;
  if (e.request) {
    const url = e.request.url ? scrubText(e.request.url.split("?")[0]!) : undefined;
    const headers = Object.fromEntries(
      Object.entries(e.request.headers ?? {})
        .filter(([k]) => /^(user-agent|referer|content-type|accept|x-request-id)$/i.test(k))
        .map(([k, x]) => [k, scrubText(String(x))]),
    );
    e.request = { url, headers };
  }
  if (e.exception?.values) {
    e.exception = {
      values: e.exception.values.map((x) => ({
        ...x,
        value: x.value ? scrubText(x.value) : x.value,
        stacktrace: x.stacktrace
          ? {
              ...x.stacktrace,
              frames: x.stacktrace.frames?.map((f) => ({ ...f, vars: undefined })),
            }
          : undefined,
      })),
    };
  }
  if (e.breadcrumbs)
    e.breadcrumbs = e.breadcrumbs.map((b) => ({
      ...b,
      message: b.message ? scrubText(b.message) : b.message,
      data: scrubValue(b.data),
    }));
  if (e.extra) e.extra = scrubValue(e.extra) as Record<string, unknown>;
  if (e.contexts) e.contexts = scrubValue(e.contexts) as Record<string, unknown>;
  if (e.tags) e.tags = scrubValue(e.tags) as Record<string, unknown>;
  return e;
}
