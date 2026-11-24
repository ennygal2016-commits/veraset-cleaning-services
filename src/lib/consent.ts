/**
 * Cookie consent (essential vs analytics). Stored in a first-party cookie the browser reads;
 * nothing non-essential (GA4, GTM, attribution) runs until the visitor opts in.
 */
export const CONSENT_COOKIE = "bn_consent";
/** First-party attribution cookie (UTM + landing page), set only with analytics consent. */
export const ATTRIBUTION_COOKIE = "bn_attr";
export const CONSENT_VERSION = 1;
export const CONSENT_MAX_AGE_S = 180 * 24 * 60 * 60;
export const CONSENT_EVENT = "bn:consent-change";
export const OPEN_CONSENT_EVENT = "bn:open-consent";

export type Consent = { v: number; analytics: boolean; ts: string };

export function parseConsent(cookieHeader: string): Consent | null {
  const raw = cookieHeader
    .split(/;\s*/)
    .find((c) => c.startsWith(`${CONSENT_COOKIE}=`))
    ?.slice(CONSENT_COOKIE.length + 1);
  if (!raw) return null;
  try {
    const c = JSON.parse(decodeURIComponent(raw)) as Partial<Consent>;
    // A new consent version (e.g. new tools) asks again.
    return c.v === CONSENT_VERSION && typeof c.analytics === "boolean" && typeof c.ts === "string"
      ? (c as Consent)
      : null;
  } catch {
    return null;
  }
}

export function serializeConsent(analytics: boolean, now = new Date()): string {
  const value: Consent = { v: CONSENT_VERSION, analytics, ts: now.toISOString() };
  return `${CONSENT_COOKIE}=${encodeURIComponent(JSON.stringify(value))}; Path=/; Max-Age=${CONSENT_MAX_AGE_S}; SameSite=Lax`;
}
