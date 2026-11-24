/**
 * Small marketing rules (pure): Google snippet preview, review-request cap, referral fraud checks,
 * gift-card codes and amounts.
 */

// ─── SEO snippet ────────────────────────────────────────────────────────────────
export const SNIPPET_TITLE_MAX = 60;
export const SNIPPET_DESCRIPTION_MAX = 160;

const cut = (s: string, max: number) =>
  s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;

export function snippetPreview(input: {
  title: string;
  description: string;
  url: string;
  siteName?: string;
}) {
  const title = input.title.trim();
  const description = input.description.trim();
  let crumb = input.url;
  try {
    const u = new URL(input.url);
    crumb = [u.host, ...u.pathname.split("/").filter(Boolean)].join(" › ");
  } catch {
    /* keep raw */
  }
  return {
    title: cut(title || input.siteName || "Untitled", SNIPPET_TITLE_MAX),
    description: cut(description, SNIPPET_DESCRIPTION_MAX),
    crumb,
    titleLength: title.length,
    descriptionLength: description.length,
    titleTooLong: title.length > SNIPPET_TITLE_MAX,
    descriptionTooLong: description.length > SNIPPET_DESCRIPTION_MAX,
    descriptionTooShort: description.length > 0 && description.length < 70,
  };
}

// ─── Review requests ─────────────────────────────────────────────────────────────
export const REVIEW_REQUEST_COOLDOWN_DAYS = 90;

/** A Google review link goes out after a 5-star rating, at most once per client per 90 days. */
export function reviewRequestAllowed(rating: number, lastSentAt: Date | null, now: Date): boolean {
  if (rating !== 5) return false;
  if (!lastSentAt) return true;
  return now.getTime() - lastSentAt.getTime() >= REVIEW_REQUEST_COOLDOWN_DAYS * 86_400_000;
}

// ─── Referral fraud checks ───────────────────────────────────────────────────────
export type ReferralParty = {
  clientId: string;
  /** Street + postal code of each property */
  addresses: { line1: string; postalCode: string }[];
  emails: string[];
  phones: string[];
  /** Stripe card fingerprints */
  cards: string[];
};

export type FraudFlag = "self" | "same_address" | "same_card" | "same_contact";

export const FRAUD_LABEL: Record<FraudFlag, string> = {
  self: "Referred themselves",
  same_address: "Same address as the referrer",
  same_card: "Same card as the referrer",
  same_contact: "Same email or phone as the referrer",
};

/** "Unit 4, 12 Main St." / "12 main street #4" → comparable key (number + first street word + postal code). */
export function addressKey(a: { line1: string; postalCode: string }): string {
  const postal = a.postalCode.replace(/\s+/g, "").toUpperCase();
  const words = a.line1
    .toLowerCase()
    .replace(/\b(unit|apt|suite|ste)\b\.?\s*\w+/g, " ")
    .replace(/#\s*\w+/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const num = words.find((w) => /^\d+[a-z]?$/.test(w)) ?? "";
  const street = words.find((w) => /^[a-z]{2,}$/.test(w)) ?? "";
  return `${num}|${street}|${postal}`;
}

const digits = (p: string) => p.replace(/\D/g, "").slice(-10);

export function referralFraudFlags(referrer: ReferralParty, referee: ReferralParty): FraudFlag[] {
  const flags = new Set<FraudFlag>();
  if (referrer.clientId === referee.clientId) flags.add("self");
  const keys = new Set(referrer.addresses.map(addressKey));
  if (referee.addresses.some((a) => keys.has(addressKey(a)))) flags.add("same_address");
  const cards = new Set(referrer.cards);
  if (referee.cards.some((c) => cards.has(c))) flags.add("same_card");
  const emails = new Set(referrer.emails.map((e) => e.trim().toLowerCase()));
  const phones = new Set(referrer.phones.map(digits).filter((d) => d.length === 10));
  if (
    referee.emails.some((e) => emails.has(e.trim().toLowerCase())) ||
    referee.phones.some((p) => phones.has(digits(p)))
  )
    flags.add("same_contact");
  return [...flags];
}

// ─── Gift cards ──────────────────────────────────────────────────────────────────
export const GIFT_CARD_AMOUNTS = [5000, 10000, 15000, 25000] as const;
export const GIFT_CARD_MIN_CENTS = 2500;
export const GIFT_CARD_MAX_CENTS = 100_000;

/** 16 characters from an unambiguous alphabet, grouped: BN-XXXX-XXXX-XXXX. */
export function formatGiftCode(random: Uint8Array): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 12; i++) s += alphabet[random[i]! % alphabet.length];
  return `BN-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

export const normalizeCode = (raw: string) => raw.trim().toUpperCase().replace(/\s+/g, "");
