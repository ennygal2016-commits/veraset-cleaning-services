/**
 * Booking wizard vocabulary + URL state codec. Pure and zod-free: imported by the client wizard.
 * Server-side validation of the same shapes lives in src/lib/validation/booking.ts.
 */

export const HOME_TYPES = [
  ["CONDO", "Condo / apartment"],
  ["HOUSE", "House"],
  ["TOWNHOUSE", "Townhouse"],
] as const;
export type HomeType = (typeof HOME_TYPES)[number][0];

export const SIZE_BANDS = [
  ["UNDER_1000", "Under 1,000 sq ft"],
  ["SQFT_1000_1499", "1,000–1,499 sq ft"],
  ["SQFT_1500_1999", "1,500–1,999 sq ft"],
  ["SQFT_2000_2999", "2,000–2,999 sq ft"],
  ["SQFT_3000_PLUS", "3,000+ sq ft"],
] as const;
export type SizeBandValue = (typeof SIZE_BANDS)[number][0];

export const BOOKING_FREQUENCIES = [
  ["ONE_TIME", "One-time", "Single visit"],
  ["WEEKLY", "Weekly", "Every week"],
  ["BIWEEKLY", "Bi-weekly", "Every 2 weeks"],
  ["EVERY_4_WEEKS", "Every 4 weeks", "Once a month"],
] as const;
export type BookingFrequency = (typeof BOOKING_FREQUENCIES)[number][0];

export const ENTRY_METHODS = [
  ["HOME", "Someone will be home"],
  ["DOOR_CODE", "Door / building code"],
  ["LOCKBOX", "Lockbox"],
  ["CONCIERGE", "Concierge / front desk"],
  ["KEY", "Hidden key"],
  ["OTHER", "Other"],
] as const;
export type EntryMethodValue = (typeof ENTRY_METHODS)[number][0];

export const BOOKING_STEPS = [
  "Your home",
  "Plan & extras",
  "Date & time",
  "Details & pay",
] as const;

/** Everything the wizard needs to rebuild itself after a refresh — kept in the URL. */
export type WizardState = {
  step: 1 | 2 | 3 | 4;
  postal: string;
  service: string;
  beds: number;
  baths: number;
  type: HomeType;
  size: SizeBandValue;
  freq: BookingFrequency;
  addons: string[];
  pets: boolean;
  dirt: 1 | 2 | 3;
  /** Toronto calendar day yyyy-MM-dd */
  date: string;
  /** Arrival window start, ISO UTC */
  slot: string;
  promo: string;
  /** Friend's referral code (/book?ref=…) */
  ref: string;
  /** Idempotency key for this booking attempt */
  k: string;
};

export const DEFAULT_STATE: Omit<WizardState, "k"> = {
  step: 1,
  postal: "",
  service: "regular-cleaning",
  beds: 2,
  baths: 1,
  type: "CONDO",
  size: "UNDER_1000",
  freq: "BIWEEKLY",
  addons: [],
  pets: false,
  dirt: 1,
  date: "",
  slot: "",
  promo: "",
  ref: "",
};

const inList = <T extends string>(
  list: readonly (readonly [T, ...string[]])[],
  v: string | null,
  fallback: T,
): T => (list.some(([k]) => k === v) ? (v as T) : fallback);
const clampInt = (v: string | null, min: number, max: number, fallback: number) => {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export const MAX_BEDS = 8;
export const MAX_BATHS = 6;

export function parseWizardState(params: URLSearchParams): Omit<WizardState, "k"> & { k: string } {
  const d = DEFAULT_STATE;
  return {
    step: clampInt(params.get("step"), 1, 4, 1) as WizardState["step"],
    postal: (params.get("postal") ?? "").slice(0, 10),
    service: (params.get("service") ?? d.service).slice(0, 80),
    beds: clampInt(params.get("beds"), 0, MAX_BEDS, d.beds),
    baths: clampInt(params.get("baths"), 1, MAX_BATHS, d.baths),
    type: inList(HOME_TYPES, params.get("type"), d.type),
    size: inList(SIZE_BANDS, params.get("size"), d.size),
    freq: inList(BOOKING_FREQUENCIES, params.get("freq"), d.freq),
    addons: (params.get("addons") ?? "").split(",").filter(Boolean).slice(0, 12),
    pets: params.get("pets") === "1",
    dirt: clampInt(params.get("dirt"), 1, 3, 1) as WizardState["dirt"],
    date: /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "") ? params.get("date")! : "",
    slot: (params.get("slot") ?? "").slice(0, 30),
    promo: (params.get("promo") ?? "").slice(0, 40),
    ref: /^[A-Za-z0-9-]{4,40}$/.test(params.get("ref") ?? "")
      ? params.get("ref")!.toUpperCase()
      : "",
    k: /^[a-zA-Z0-9-]{8,64}$/.test(params.get("k") ?? "") ? params.get("k")! : "",
  };
}

/** Only non-default values are written, so URLs stay short. */
export function serializeWizardState(s: WizardState): string {
  const p = new URLSearchParams();
  const d = DEFAULT_STATE as Record<string, unknown>;
  for (const [key, value] of Object.entries(s)) {
    const v = Array.isArray(value)
      ? value.join(",")
      : typeof value === "boolean"
        ? value
          ? "1"
          : ""
        : String(value);
    const dv = Array.isArray(d[key])
      ? (d[key] as string[]).join(",")
      : typeof d[key] === "boolean"
        ? d[key]
          ? "1"
          : ""
        : String(d[key] ?? "");
    if (v && v !== dv) p.set(key, v);
  }
  return p.toString();
}
