/** Seed helpers: deterministic randomness, Toronto dates, sample pricing. */
import { addDays, format, parseISO } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

import type { Frequency, SizeBand } from "@prisma/client";

import { ADD_ONS, FREQUENCY_DISCOUNT_BPS, PRICING, type ServiceSlug } from "./data";

export const TZ = "America/Toronto";
export const HST_BPS = 1300;

// ─── Deterministic PRNG (mulberry32) so every seed run produces the same data ──
let state = 20261111;
export function reseed(seed: number) {
  state = seed;
}
export function rand(): number {
  state |= 0;
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const int = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;
export const chance = (p: number) => rand() < p;
export function pick<T>(items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)]!;
}
export function pickWeighted<T>(items: readonly (readonly [T, number])[]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let roll = rand() * total;
  for (const [item, w] of items) if ((roll -= w) <= 0) return item;
  return items[items.length - 1]![0];
}

// ─── Toronto calendar helpers ─────────────────────────────────────────────────
/** Today's calendar date in Toronto, "yyyy-MM-dd". */
export const torontoToday = (now = new Date()) => formatInTimeZone(now, TZ, "yyyy-MM-dd");

/** "yyyy-MM-dd" shifted by n days. */
export const shiftDay = (ymd: string, days: number) =>
  format(addDays(parseISO(ymd), days), "yyyy-MM-dd");

/** Value for a @db.Date column (UTC midnight of that calendar day). */
export const dbDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

/** Toronto wall-clock time → UTC instant. minute = minutes after midnight. */
export const torontoAt = (ymd: string, minute: number) =>
  fromZonedTime(
    `${ymd}T${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}:00`,
    TZ,
  );

export const dayOfWeek = (ymd: string) => parseISO(ymd).getDay(); // 0 Sun … 6 Sat

export const minutesToHours = (m: number) => Math.round((m / 60) * 10) / 10;

// ─── Sample pricing (mirrors the PricingRule rows; the real engine is Phase 6) ──
export type PriceInput = {
  service: ServiceSlug;
  sizeBand: SizeBand;
  bedrooms: number;
  bathrooms: number;
  addOnSlugs?: string[];
  frequency: Frequency;
  hasPets?: boolean;
  dirtiness?: 1 | 2 | 3;
  weekend?: boolean;
  teamSize?: number;
};

export function priceJob(input: PriceInput) {
  const p = PRICING[input.service];
  const base = p.base[input.sizeBand];
  const rooms = input.bedrooms * p.perBedroom + input.bathrooms * p.perBathroom;
  const addOns = (input.addOnSlugs ?? []).map((s) => ADD_ONS.find((a) => a.slug === s)!);
  const addOnCents = addOns.reduce((s, a) => s + a.priceCents, 0);
  let subtotal = base + rooms + addOnCents;

  let surcharge = 0;
  if (input.hasPets) surcharge += 1500;
  if (input.dirtiness === 2) surcharge += Math.round(subtotal * 0.15);
  if (input.dirtiness === 3) surcharge += Math.round(subtotal * 0.3);
  if (input.weekend) surcharge += Math.round(subtotal * 0.1);
  subtotal = Math.max(subtotal, 12000);

  const discountBps = FREQUENCY_DISCOUNT_BPS[input.frequency] ?? 0;
  const discount = Math.round(((subtotal + surcharge) * discountBps) / 10000);
  const taxable = subtotal + surcharge - discount;
  const tax = Math.round((taxable * HST_BPS) / 10000);

  const labour =
    p.minutes.base[input.sizeBand] +
    input.bedrooms * p.minutes.perBedroom +
    input.bathrooms * p.minutes.perBathroom +
    addOns.reduce((s, a) => s + a.extraMinutes, 0);
  const teamSize = input.teamSize ?? 2;

  return {
    subtotalCents: subtotal,
    surchargeCents: surcharge,
    discountCents: discount,
    taxCents: tax,
    totalCents: taxable + tax,
    labourMinutes: labour,
    estimatedMinutes: Math.ceil(labour / teamSize),
    teamSize,
    snapshot: {
      engine: "seed-v1",
      baseCents: base,
      roomsCents: rooms,
      addOns: addOns.map((a) => ({ slug: a.slug, priceCents: a.priceCents })),
      surchargeCents: surcharge,
      frequencyDiscountBps: discountBps,
      taxRateBps: HST_BPS,
    },
  };
}

/** Commercial work is quoted hourly per cleaner. */
export function priceCommercial(hours: number, teamSize: number, rateCents = 5500) {
  const subtotal = Math.round(hours * teamSize * rateCents);
  const tax = Math.round((subtotal * HST_BPS) / 10000);
  return {
    subtotalCents: subtotal,
    surchargeCents: 0,
    discountCents: 0,
    taxCents: tax,
    totalCents: subtotal + tax,
    labourMinutes: hours * 60 * teamSize,
    estimatedMinutes: hours * 60,
    teamSize,
    snapshot: {
      engine: "seed-v1",
      hourlyRateCents: rateCents,
      hours,
      teamSize,
      taxRateBps: HST_BPS,
    },
  };
}

export const postal = (fsa: string) =>
  `${fsa} ${int(1, 9)}${pick("ABCEGHJKLMNPRSTVWXYZ".split(""))}${int(1, 9)}`;
/**
 * Fictional 555-01XX numbers on Sudbury area codes. Unique per seed run: inbound SMS is matched to a
 * contact by its last 10 digits, so two demo contacts must never share a number.
 */
const usedPhones = new Set<string>();
export const phone = (area?: string) => {
  for (let tries = 0; ; tries++) {
    if (tries > 5000) throw new Error("Seed ran out of unique demo phone numbers");
    const n = `+1${area ?? pick(["705", "249", "683"])}555${String(int(100, 199)).padStart(4, "0")}`;
    if (!usedPhones.has(n)) {
      usedPhones.add(n);
      return n;
    }
  }
};
