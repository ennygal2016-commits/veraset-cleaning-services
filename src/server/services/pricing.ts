/**
 * Pricing service: loads versioned PricingRules, add-ons, zone, holidays and promo from the DB and
 * runs the pure engine (pricing-engine.ts). Used by the booking wizard (live summary) and booking.
 */
import "server-only";

import type { Prisma } from "@prisma/client";

import { findZone } from "@/lib/postal";
import { quoteInputSchema, type ParsedQuoteInput, type QuoteInput } from "@/lib/validation/booking";
import { db } from "@/server/db";

import { computeQuote, type Quote, type Rule } from "./pricing-engine";
import type { PromoContext } from "./pricing-promo";

export class BookingError extends Error {
  constructor(
    public code:
      | "service_unavailable"
      | "addon_unavailable"
      | "outside_area"
      | "slot_unavailable"
      | "invalid_input"
      | "payment_unavailable"
      /** Client is blacklisted: online booking refused (the office can still book by phone). */
      | "booking_blocked",
    message: string,
  ) {
    super(message);
    this.name = "BookingError";
  }
}

type Tx = Prisma.TransactionClient | typeof db;

export type QuoteResult = {
  quote: Quote;
  input: ParsedQuoteInput;
  service: {
    id: string;
    slug: string;
    name: string;
    requiredSkill: string | null;
    checklistTemplateId: string | null;
  };
  addOns: { id: string; slug: string; name: string; priceCents: number; extraMinutes: number }[];
  zone: { id: string; code: string; name: string; surchargeCents: number } | null;
};

/** Validate + price. `email` (when known) lets per-client promo limits apply. */
export async function quote(
  raw: QuoteInput,
  opts: { email?: string; now?: Date; tx?: Tx } = {},
): Promise<QuoteResult> {
  const parsed = quoteInputSchema.safeParse(raw);
  if (!parsed.success)
    throw new BookingError(
      "invalid_input",
      parsed.error.issues[0]?.message ?? "Invalid booking details",
    );
  const input = parsed.data;
  const tx = opts.tx ?? db;
  const now = opts.now ?? new Date();

  const service = await tx.service.findFirst({
    where: {
      slug: input.serviceSlug,
      active: true,
      bookableOnline: true,
      category: "RESIDENTIAL",
      deletedAt: null,
    },
    include: { addOns: { where: { active: true, deletedAt: null } } },
  });
  if (!service)
    throw new BookingError("service_unavailable", "That service can't be booked online.");

  const wanted = [...new Set(input.addOnSlugs)];
  const addOns = service.addOns
    .filter((a) => wanted.includes(a.slug))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  if (addOns.length !== wanted.length)
    throw new BookingError(
      "addon_unavailable",
      "One of those extras isn't available for this service.",
    );

  const zone = input.postalCode ? await zoneFor(input.postalCode, tx) : null;
  const [rules, taxRateBps, holidays, promo] = await Promise.all([
    loadRules(service.id, tx),
    taxRate(tx),
    tx.holiday.findMany({ select: { date: true } }),
    input.promoCode ? promoContext(input.promoCode, opts.email, service.id, tx) : null,
  ]);

  const q = computeQuote(
    {
      service: {
        id: service.id,
        slug: service.slug,
        name: service.name,
        taxable: service.taxable,
        defaultTeamSize: service.defaultTeamSize,
      },
      propertyType: input.propertyType,
      sizeBand: input.sizeBand,
      bedrooms: input.bedrooms,
      bathrooms: input.bathrooms,
      addOns,
      dirtiness: input.dirtiness,
      hasPets: input.hasPets,
      frequency: input.frequency,
      windowStart: input.windowStart ?? null,
      zone,
      promo,
    },
    {
      rules,
      now,
      taxRateBps,
      holidays: new Set(holidays.map((h) => h.date.toISOString().slice(0, 10))),
    },
  );
  return {
    quote: q,
    input,
    service: {
      id: service.id,
      slug: service.slug,
      name: service.name,
      requiredSkill: service.requiredSkill,
      checklistTemplateId: service.checklistTemplateId,
    },
    addOns: addOns.map(({ id, slug, name, priceCents, extraMinutes }) => ({
      id,
      slug,
      name,
      priceCents,
      extraMinutes,
    })),
    zone: zone
      ? { id: zone.id, code: zone.code, name: zone.name, surchargeCents: zone.surchargeCents }
      : null,
  };
}

export async function zoneFor(postalCode: string, tx: Tx = db) {
  const zones = await tx.serviceZone.findMany({
    where: { active: true, deletedAt: null },
    include: { city: { select: { id: true, name: true } } },
  });
  return findZone(postalCode, zones);
}

async function loadRules(serviceId: string, tx: Tx): Promise<Rule[]> {
  const rows = await tx.pricingRule.findMany({
    where: { active: true, deletedAt: null, OR: [{ serviceId: null }, { serviceId }] },
    include: { versions: true },
  });
  return rows.map((r) => ({
    id: r.id,
    key: r.key,
    name: r.name,
    type: r.type,
    serviceId: r.serviceId,
    priority: r.priority,
    active: r.active,
    versions: r.versions.map((v) => ({
      id: v.id,
      version: v.version,
      amountType: v.amountType,
      amount: v.amount,
      conditions: (v.conditions ?? {}) as Record<string, unknown>,
      validFrom: v.validFrom,
      validTo: v.validTo,
    })),
  }));
}

export async function taxRate(tx: Tx = db): Promise<number> {
  const row = await tx.setting.findUnique({ where: { key: "tax" } });
  const bps = (row?.value as { rateBps?: unknown } | null)?.rateBps;
  return typeof bps === "number" && Number.isInteger(bps) && bps >= 0 ? bps : 1300;
}

async function promoContext(
  code: string,
  email: string | undefined,
  serviceId: string,
  tx: Tx,
): Promise<PromoContext> {
  const record = await tx.promo.findUnique({ where: { code } });
  const client = email
    ? await tx.client.findFirst({
        where: { email: email.toLowerCase(), deletedAt: null },
        select: { id: true },
      })
    : null;
  const [clientRedemptions, priorJobs] = client
    ? await Promise.all([
        record
          ? tx.job.count({
              where: {
                clientId: client.id,
                promoId: record.id,
                status: { not: "CANCELLED" },
                deletedAt: null,
              },
            })
          : 0,
        tx.job.count({
          where: { clientId: client.id, status: { not: "CANCELLED" }, deletedAt: null },
        }),
      ])
    : [0, 0];
  return {
    code,
    record,
    clientRedemptions,
    isFirstClean: priorJobs === 0,
    serviceIds: [serviceId],
  };
}
