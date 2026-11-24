/** Portal quotes: view (marks VIEWED) and accept with an e-signature (typed name + consent + IP + time). */
import "server-only";

import { z } from "zod";

import { quoteLabel, quoteTotals } from "@/lib/quote-math";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { convertAcceptedQuote } from "@/server/services/crm/quote-convert";
import { notifyOffice } from "@/server/services/leads";
import { taxRate } from "@/server/services/pricing";

import { isUuid } from "./bookings";
import { quoteWhere, type PortalScope } from "./scope-where";

export const SIGN_WORDING =
  "I accept this quote and its terms, and I'm authorised to sign for my organisation. Typing my name is my electronic signature.";

export const signSchema = z.object({
  name: z.string().trim().min(2, "Type your full name to sign").max(120),
  agree: z.literal(true, { message: "Tick the box to accept the terms" }),
  /** Optional lines the client ticked (others stay unselected). */
  optionalLineIds: z.array(z.uuid()).max(60).default([]),
});

export async function listQuotes(scope: PortalScope) {
  return db.quote.findMany({
    where: quoteWhere(scope),
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      number: true,
      title: true,
      status: true,
      totalCents: true,
      expiresAt: true,
      sentAt: true,
      signedAt: true,
    },
  });
}

export async function getQuote(
  scope: PortalScope,
  quoteId: string,
  opts: { markViewed?: boolean } = {},
) {
  if (!isUuid(quoteId)) return null;
  const quote = await db.quote.findFirst({
    where: quoteWhere(scope, { id: quoteId }),
    include: {
      lines: { orderBy: { sortOrder: "asc" } },
      property: { select: { label: true, line1: true, city: true } },
    },
  });
  if (!quote) return null;
  if (opts.markViewed && quote.status === "SENT") {
    await db.quote.updateMany({
      where: { id: quote.id, status: "SENT" },
      data: { status: "VIEWED", viewedAt: new Date() },
    });
    quote.status = "VIEWED";
  }
  return quote;
}

export function isExpired(q: { expiresAt: Date | null }, now = new Date()) {
  return Boolean(q.expiresAt && q.expiresAt.getTime() <= now.getTime());
}

export async function acceptQuote(
  scope: PortalScope,
  quoteId: string,
  raw: z.input<typeof signSchema>,
  ctx: { ip?: string | null; userAgent?: string | null; now?: Date },
) {
  const parsed = signSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false as const,
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  const now = ctx.now ?? new Date();
  const quote = await getQuote(scope, quoteId);
  if (!quote) return { ok: false as const, error: "Quote not found." };
  if (!["SENT", "VIEWED"].includes(quote.status))
    return { ok: false as const, error: "This quote can no longer be accepted." };
  if (isExpired(quote, now)) {
    await db.quote.update({ where: { id: quote.id }, data: { status: "EXPIRED" } });
    return { ok: false as const, error: "This quote has expired. Ask us for an updated one." };
  }
  // The client's choice of optional items sets the final price they sign for.
  const chosen = new Set(parsed.data.optionalLineIds);
  const lines = quote.lines.map((l) => ({ ...l, isSelected: !l.isOptional || chosen.has(l.id) }));
  const totals = quoteTotals(
    lines,
    { discountCents: quote.discountCents, discountBps: quote.discountBps },
    await taxRate(),
  );
  const accepted = await db.$transaction(async (tx) => {
    const { count } = await tx.quote.updateMany({
      where: { ...quoteWhere(scope, { id: quote.id }), status: { in: ["SENT", "VIEWED"] } },
      data: {
        status: "ACCEPTED",
        acceptedAt: now,
        signedAt: now,
        signatureName: parsed.data.name,
        signatureIp: ctx.ip ?? null,
        signatureUserAgent: ctx.userAgent?.slice(0, 500) ?? null,
        signedById: scope.userId,
        ...totals,
      },
    });
    if (!count) return false;
    for (const l of lines.filter((x) => x.isOptional))
      await tx.quoteLine.update({ where: { id: l.id }, data: { isSelected: l.isSelected } });
    return true;
  });
  if (!accepted) return { ok: false as const, error: "This quote can no longer be accepted." };
  const extras = lines.filter((l) => l.isOptional && l.isSelected).map((l) => l.description);
  await logAudit({
    actor: { id: scope.userId },
    action: "UPDATE",
    entity: "Quote",
    entityId: quote.id,
    before: { status: quote.status, totalCents: quote.totalCents },
    after: {
      status: "ACCEPTED",
      signatureName: parsed.data.name,
      signedAt: now,
      wording: SIGN_WORDING,
      totalCents: totals.totalCents,
      optionalItems: extras,
    },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  const conversion = await convertAcceptedQuote(quote.id, { now });
  await notifyOffice(
    `Quote ${quoteLabel(quote)} accepted`,
    [
      `${quote.title}`,
      `Signed by ${parsed.data.name} at ${now.toISOString()} from ${ctx.ip ?? "unknown IP"}.`,
      extras.length ? `Optional items chosen: ${extras.join(", ")}` : "",
      conversion.status === "converted"
        ? `Client activated; ${conversion.jobIds.length} visit(s) booked. Next: assign a team.`
        : `Next: schedule the work manually (${conversion.reason}).`,
    ],
    { permission: "leads.view", entity: { type: "Quote", id: quote.id } },
  );
  return { ok: true as const };
}
