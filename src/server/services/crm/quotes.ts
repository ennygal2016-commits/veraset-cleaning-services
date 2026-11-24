/**
 * Quote builder (PRD §7.2): drafts from a template or blank, line items from services/add-ons or
 * custom, optional items, fixed/% discount, HST, expiry, internal notes, versions (Q-2026-0007 v2).
 * Only DRAFT versions are editable; "Revise" copies a sent quote into the next version.
 */
import "server-only";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { nextQuoteNumber, quoteTotals } from "@/lib/quote-math";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { quote as engineQuote, taxRate } from "@/server/services/pricing";
import { torontoYmd } from "@/server/services/pricing-time";

import type { ActionResult } from "./lead-actions";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
type Tx = Prisma.TransactionClient;

export const QUOTE_FREQUENCIES = [
  "ONE_TIME",
  "WEEKLY",
  "BIWEEKLY",
  "EVERY_4_WEEKS",
  "MONTHLY",
] as const;
export const DEFAULT_TERMS =
  "Prices include the scope listed above. HST is extra where shown. Visits are scheduled in 2-hour arrival windows. Changes within 48 hours of a visit may carry a fee. Either party may end a recurring plan with 14 days' notice.";
const DENIED = { ok: false as const, error: "You don't have permission to edit quotes." };

const lineSchema = z.object({
  serviceId: z.uuid().nullish(),
  addOnId: z.uuid().nullish(),
  room: z.string().trim().max(60).nullish(),
  description: z.string().trim().min(1, "Describe the item").max(300),
  quantity: z.coerce.number().int().min(1, "At least 1").max(999),
  unitPriceCents: z.coerce.number().int().min(0, "Price can't be negative").max(10_000_000),
  isOptional: z.boolean().default(false),
});

export const quoteEditorSchema = z
  .object({
    title: z.string().trim().min(3, "Give the quote a title").max(160),
    frequency: z.enum(QUOTE_FREQUENCIES),
    startDate: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
    windowStartMinute: z.coerce.number().int().min(360).max(1200).nullish(),
    expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick an expiry date"),
    notes: z.string().trim().max(4000).optional(),
    terms: z.string().trim().max(4000).optional(),
    internalNotes: z.string().trim().max(4000).optional(),
    discountMode: z.enum(["none", "amount", "percent"]).default("none"),
    discountValue: z.coerce.number().min(0).max(1_000_000).default(0),
    lines: z.array(lineSchema).min(1, "Add at least one line").max(60),
  })
  .refine((d) => d.discountMode !== "percent" || d.discountValue <= 100, {
    message: "A percentage can't exceed 100",
    path: ["discountValue"],
  });
export type QuoteEditorInput = z.input<typeof quoteEditorSchema>;

export function discountFields(d: { discountMode: string; discountValue: number }) {
  if (d.discountMode === "percent" && d.discountValue > 0)
    return { discountBps: Math.round(d.discountValue * 100), discountCents: 0 };
  if (d.discountMode === "amount" && d.discountValue > 0)
    return { discountBps: null, discountCents: Math.round(d.discountValue * 100) };
  return { discountBps: null, discountCents: 0 };
}

async function nextNumber(tx: Tx, now: Date) {
  const year = Number(torontoYmd(now).slice(0, 4));
  const last = await tx.quote.findFirst({
    where: { number: { startsWith: `Q-${year}-` } },
    orderBy: { number: "desc" },
    select: { number: true },
  });
  return nextQuoteNumber(year, last?.number);
}

type TemplateLine = {
  description: string;
  quantity?: number;
  unitPriceCents: number;
  isOptional?: boolean;
  serviceSlug?: string;
  room?: string;
};

/** New DRAFT for a lead or client, from a template or blank. Retries if two drafts race for a number. */
export async function createDraft(
  user: Actor,
  args: { leadId?: string | null; clientId?: string | null; templateId?: string | null },
  ctx: Ctx = {},
): Promise<ActionResult<{ quoteId: string }>> {
  if (!can(user, "leads.edit")) return DENIED;
  const now = ctx.now ?? new Date();
  const lead =
    args.leadId && z.uuid().safeParse(args.leadId).success
      ? await db.lead.findFirst({
          where: { id: args.leadId, deletedAt: null },
          include: { service: true },
        })
      : null;
  const client =
    !lead && args.clientId && z.uuid().safeParse(args.clientId).success
      ? await db.client.findFirst({
          where: { id: args.clientId, deletedAt: null },
          include: { properties: { where: { deletedAt: null }, take: 1 } },
        })
      : null;
  if (!lead && !client) return { ok: false, error: "Choose a lead or client for this quote." };
  const template =
    args.templateId && z.uuid().safeParse(args.templateId).success
      ? await db.quoteTemplate.findFirst({
          where: { id: args.templateId, active: true, deletedAt: null },
        })
      : null;

  const services = await db.service.findMany({
    where: { deletedAt: null },
    select: { id: true, slug: true, name: true },
  });
  const bySlug = new Map(services.map((s) => [s.slug, s]));
  const tLines = (template?.lines ?? []) as TemplateLine[];
  const lines = tLines.length
    ? tLines.map((l, i) => ({
        serviceId: l.serviceSlug ? (bySlug.get(l.serviceSlug)?.id ?? null) : null,
        room: l.room ?? null,
        description: l.description,
        quantity: l.quantity ?? 1,
        unitPriceCents: l.unitPriceCents,
        totalCents: (l.quantity ?? 1) * l.unitPriceCents,
        isOptional: Boolean(l.isOptional),
        isSelected: !l.isOptional,
        sortOrder: i,
      }))
    : lead?.service
      ? [
          {
            serviceId: lead.service.id,
            room: null,
            description: lead.service.name,
            quantity: 1,
            unitPriceCents: 0,
            totalCents: 0,
            isOptional: false,
            isSelected: true,
            sortOrder: 0,
          },
        ]
      : [];
  const who = lead
    ? (lead.companyName ?? [lead.firstName, lead.lastName].filter(Boolean).join(" "))
    : client!.displayName;
  const rate = await taxRate();
  const totals = quoteTotals(lines, {}, rate);
  const frequency = (template?.frequency ??
    (lead?.frequency && lead.frequency !== "CUSTOM"
      ? lead.frequency
      : "ONE_TIME")) as (typeof QUOTE_FREQUENCIES)[number];

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const q = await db.$transaction(async (tx) => {
        const created = await tx.quote.create({
          data: {
            number: await nextNumber(tx, now),
            version: 1,
            status: "DRAFT",
            leadId: lead?.id ?? null,
            clientId: client?.id ?? lead?.clientId ?? null,
            propertyId: client?.properties[0]?.id ?? null,
            templateId: template?.id ?? null,
            title: template
              ? `${who} — ${template.title}`
              : `${who} — ${lead?.service?.name ?? "cleaning"}`,
            frequency,
            notes: template?.notes ?? null,
            terms: template?.terms ?? DEFAULT_TERMS,
            startDate: lead?.preferredDate ?? null,
            windowStartMinute: 540,
            expiresAt: new Date(now.getTime() + 30 * 86_400_000),
            ...totals,
            createdById: user.id,
            lines: { create: lines },
          },
        });
        await logAudit(
          {
            actor: { id: user.id },
            action: "CREATE",
            entity: "Quote",
            entityId: created.id,
            after: {
              number: created.number,
              leadId: lead?.id,
              clientId: client?.id,
              templateId: template?.id ?? null,
            },
            ip: ctx.ip,
            userAgent: ctx.userAgent,
          },
          tx,
        );
        return created;
      });
      return { ok: true, quoteId: q.id };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002" &&
        attempt < 3
      )
        continue;
      throw err;
    }
  }
  return { ok: false, error: "Couldn't number the quote. Try again." };
}

/** Save a DRAFT: replaces lines, recomputes totals (optional lines start unticked for the client). */
export async function saveQuote(
  user: Actor,
  quoteId: string,
  raw: QuoteEditorInput,
  ctx: Ctx = {},
): Promise<ActionResult> {
  if (!can(user, "leads.edit") || !z.uuid().safeParse(quoteId).success) return DENIED;
  const parsed = quoteEditorSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      error:
        issue?.path[0] === "lines" && issue.path.length > 1
          ? `Line ${Number(issue.path[1]) + 1}: ${issue.message}`
          : (issue?.message ?? "Check the quote."),
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [i.path.join("."), i.message]),
      ),
    };
  }
  const d = parsed.data;
  const existing = await db.quote.findFirst({ where: { id: quoteId, deletedAt: null } });
  if (!existing) return { ok: false, error: "Quote not found." };
  if (existing.status !== "DRAFT")
    return { ok: false, error: "Sent quotes can't be edited. Revise it to create a new version." };
  const lines = d.lines.map((l, i) => ({
    serviceId: l.serviceId ?? null,
    addOnId: l.addOnId ?? null,
    room: l.room || null,
    description: l.description,
    quantity: l.quantity,
    unitPriceCents: l.unitPriceCents,
    totalCents: l.quantity * l.unitPriceCents,
    isOptional: l.isOptional,
    isSelected: !l.isOptional,
    sortOrder: i,
  }));
  const discount = discountFields(d);
  const totals = quoteTotals(lines, discount, await taxRate());
  await db.$transaction(async (tx) => {
    await tx.quoteLine.deleteMany({ where: { quoteId } });
    await tx.quote.update({
      where: { id: quoteId },
      data: {
        title: d.title,
        frequency: d.frequency,
        startDate: d.startDate ? new Date(`${d.startDate}T00:00:00Z`) : null,
        windowStartMinute: d.windowStartMinute ?? null,
        expiresAt: new Date(`${d.expiresOn}T23:59:59-05:00`),
        notes: d.notes || null,
        terms: d.terms || null,
        internalNotes: d.internalNotes || null,
        discountBps: discount.discountBps,
        ...totals,
        lines: { create: lines },
      },
    });
    await logAudit(
      {
        actor: { id: user.id },
        action: "UPDATE",
        entity: "Quote",
        entityId: quoteId,
        before: { totalCents: existing.totalCents },
        after: { totalCents: totals.totalCents, lines: lines.length, frequency: d.frequency },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  return { ok: true };
}

/** New DRAFT version (same number, version + 1) copied from any version; the latest draft is reused. */
export async function reviseQuote(
  user: Actor,
  quoteId: string,
  ctx: Ctx = {},
): Promise<ActionResult<{ quoteId: string }>> {
  if (!can(user, "leads.edit") || !z.uuid().safeParse(quoteId).success) return DENIED;
  const src = await db.quote.findFirst({
    where: { id: quoteId, deletedAt: null },
    include: { lines: { orderBy: { sortOrder: "asc" } } },
  });
  if (!src) return { ok: false, error: "Quote not found." };
  if (src.status === "ACCEPTED")
    return { ok: false, error: "An accepted quote can't be revised. Start a new quote." };
  const versions = await db.quote.findMany({
    where: { number: src.number, deletedAt: null },
    orderBy: { version: "desc" },
  });
  const draft = versions.find((v) => v.status === "DRAFT");
  if (draft) return { ok: true, quoteId: draft.id };
  // Copy the editable content only (never status, signature or send timestamps).
  const copy = {
    number: src.number,
    leadId: src.leadId,
    clientId: src.clientId,
    propertyId: src.propertyId,
    templateId: src.templateId,
    title: src.title,
    notes: src.notes,
    terms: src.terms,
    internalNotes: src.internalNotes,
    frequency: src.frequency,
    startDate: src.startDate,
    windowStartMinute: src.windowStartMinute,
    expiresAt: src.expiresAt,
    subtotalCents: src.subtotalCents,
    discountBps: src.discountBps,
    discountCents: src.discountCents,
    taxCents: src.taxCents,
    totalCents: src.totalCents,
  };
  try {
    const q = await db.$transaction(async (tx) => {
      const created = await tx.quote.create({
        data: {
          ...copy,
          version: versions[0]!.version + 1,
          parentQuoteId: src.id,
          status: "DRAFT",
          createdById: user.id,
          lines: {
            create: src.lines.map((l) => ({
              serviceId: l.serviceId,
              addOnId: l.addOnId,
              room: l.room,
              description: l.description,
              quantity: l.quantity,
              unitPriceCents: l.unitPriceCents,
              totalCents: l.totalCents,
              isOptional: l.isOptional,
              isSelected: !l.isOptional,
              sortOrder: l.sortOrder,
            })),
          },
        },
      });
      await logAudit(
        {
          actor: { id: user.id },
          action: "CREATE",
          entity: "Quote",
          entityId: created.id,
          after: { number: created.number, version: created.version, revisedFrom: src.id },
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        tx,
      );
      return created;
    });
    return { ok: true, quoteId: q.id };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
      return { ok: false, error: "Someone else just revised this quote. Refresh and try again." };
    throw err;
  }
}

export async function getQuoteForEdit(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const q = await db.quote.findFirst({
    where: { id, deletedAt: null },
    include: {
      lines: { orderBy: { sortOrder: "asc" } },
      lead: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          companyName: true,
          email: true,
          phone: true,
          addressLine1: true,
          city: true,
          postalCode: true,
          status: true,
          bedrooms: true,
          bathrooms: true,
          sqft: true,
          propertyType: true,
          frequency: true,
          serviceId: true,
        },
      },
      client: { select: { id: true, displayName: true, email: true, status: true } },
      property: { select: { id: true, label: true, line1: true, city: true, postalCode: true } },
      plans: { select: { id: true } },
      jobs: { select: { id: true, number: true }, orderBy: { serviceDate: "asc" }, take: 20 },
    },
  });
  if (!q) return null;
  const versions = await db.quote.findMany({
    where: { number: q.number, deletedAt: null },
    orderBy: { version: "asc" },
    select: { id: true, version: true, status: true, totalCents: true, sentAt: true },
  });
  return { ...q, versions };
}
export type QuoteForEdit = NonNullable<Awaited<ReturnType<typeof getQuoteForEdit>>>;

const SIZE_FROM_SQFT = (sqft: number | null) =>
  !sqft
    ? "SQFT_1000_1499"
    : sqft < 1000
      ? "UNDER_1000"
      : sqft < 1500
        ? "SQFT_1000_1499"
        : sqft < 2000
          ? "SQFT_1500_1999"
          : sqft < 3000
            ? "SQFT_2000_2999"
            : "SQFT_3000_PLUS";

/** Line-item catalogue: services (with an engine price for residential leads), add-ons, templates. */
export async function quoteCatalog(lead?: QuoteForEdit["lead"] | null) {
  const [services, addOns, templates] = await Promise.all([
    db.service.findMany({
      where: { active: true, deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, slug: true, name: true, bookableOnline: true },
    }),
    db.addOn.findMany({
      where: { active: true, deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, priceCents: true },
    }),
    db.quoteTemplate.findMany({
      where: { active: true, deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, title: true, frequency: true },
    }),
  ]);
  const residential =
    lead &&
    ["HOUSE", "TOWNHOUSE", "CONDO", "APARTMENT"].includes(lead.propertyType ?? "") &&
    lead.postalCode;
  const freq =
    lead?.frequency === "MONTHLY"
      ? "EVERY_4_WEEKS"
      : lead?.frequency && lead.frequency !== "CUSTOM"
        ? lead.frequency
        : "ONE_TIME";
  const priced = await Promise.all(
    services.map(async (s) => {
      if (!residential || !s.bookableOnline) return { ...s, suggestedCents: null as number | null };
      try {
        const { quote: q } = await engineQuote({
          serviceSlug: s.slug,
          propertyType:
            lead.propertyType === "APARTMENT" ? "CONDO" : (lead.propertyType as "HOUSE"),
          sizeBand: SIZE_FROM_SQFT(lead.sqft),
          bedrooms: lead.bedrooms ?? 2,
          bathrooms: Math.max(1, lead.bathrooms ?? 1),
          frequency: freq as "ONE_TIME",
          postalCode: lead.postalCode ?? undefined,
        });
        const preTax = (q.recurringTotalCents ?? q.totalCents) - q.taxCents;
        return { ...s, suggestedCents: preTax > 0 ? preTax : null };
      } catch {
        return { ...s, suggestedCents: null };
      }
    }),
  );
  return { services: priced, addOns, templates, taxRateBps: await taxRate() };
}
export type QuoteCatalog = Awaited<ReturnType<typeof quoteCatalog>>;
