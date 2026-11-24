/**
 * Send a quote: the lead gets a prospect portal account (Client status LEAD + primary contact +
 * CLIENT login, no password — they sign in by magic link), older versions are superseded, the
 * lead moves to "Quote sent", and the client receives an email with a link to view, accept and
 * e-sign in the portal (plus the branded PDF link).
 */
import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { env } from "@/env";
import { formatCents } from "@/lib/money";
import { leadType } from "@/lib/pipeline";
import { quoteLabel } from "@/lib/quote-math";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { notify } from "@/server/services/notify/engine";
import { logAudit } from "@/server/services/audit";

import type { ActionResult } from "./lead-actions";

type Actor = Pick<AuthUser, "id" | "permissions"> & { name?: string | null };
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
type Tx = Prisma.TransactionClient;
type LeadRow = NonNullable<Awaited<ReturnType<typeof db.lead.findFirst>>>;

/** What must be true before a quote can go out (and later convert without guesswork). */
export function sendProblems(
  q: {
    lines: { serviceId: string | null; isOptional: boolean }[];
    totalCents: number;
    expiresAt: Date | null;
    startDate: Date | null;
    windowStartMinute: number | null;
    clientId: string | null;
    propertyId: string | null;
  },
  lead: Pick<LeadRow, "email" | "addressLine1" | "postalCode" | "city"> | null,
  now: Date,
): string[] {
  const out: string[] = [];
  if (!q.lines.some((l) => l.serviceId && !l.isOptional))
    out.push("Add at least one required line linked to a service.");
  if (q.totalCents <= 0) out.push("The quote total must be more than $0.");
  if (!q.expiresAt || q.expiresAt <= now) out.push("Set an expiry date in the future.");
  if (!q.startDate || q.windowStartMinute == null)
    out.push("Set the proposed first visit date and arrival time.");
  if (!q.clientId) {
    if (!lead?.email) out.push("The lead needs an email address to receive the quote.");
    if (!lead?.addressLine1 || !lead.postalCode || !lead.city)
      out.push("Add the service address (street, city, postal code) to the lead.");
  } else if (!q.propertyId && !(lead?.addressLine1 && lead.postalCode && lead.city))
    out.push("Choose the client's property or add the address to the lead.");
  return out;
}

/** Client (LEAD) + primary contact + CLIENT login for a lead, or the existing client with that email. */
export async function ensureProspect(
  tx: Tx,
  lead: LeadRow,
  actorId: string,
): Promise<{ clientId: string; created: boolean } | { error: string }> {
  if (lead.clientId) return { clientId: lead.clientId, created: false };
  const email = lead.email!.toLowerCase();
  const user = await tx.user.findUnique({
    where: { email },
    include: {
      contact: { select: { clientId: true } },
      roles: { include: { role: { select: { key: true } } } },
    },
  });
  if (user?.contact) return { clientId: user.contact.clientId, created: false };
  if (user && user.roles.some((r) => !["CLIENT", "CLIENT_CONTACT"].includes(r.role.key)))
    return {
      error: "That email belongs to a staff account. Use a different email for the client.",
    };

  const role = await tx.role.findUniqueOrThrow({ where: { key: "CLIENT" } });
  const name = [lead.firstName, lead.lastName].filter(Boolean).join(" ");
  const type = leadType(lead) === "Commercial" ? "COMMERCIAL" : "RESIDENTIAL";
  const login =
    user ??
    (await tx.user.create({
      data: {
        email,
        name,
        phone: lead.phone,
        status: "ACTIVE",
        roles: { create: { roleId: role.id } },
      },
    }));
  const client = await tx.client.create({
    data: {
      type,
      status: "LEAD",
      displayName: lead.companyName ?? name,
      companyName: lead.companyName,
      email,
      phone: lead.phone,
      createdById: actorId,
      contacts: {
        create: {
          firstName: lead.firstName,
          lastName: lead.lastName,
          email,
          phone: lead.phone,
          isPrimary: true,
          isBilling: true,
          userId: login.id,
          createdById: actorId,
        },
      },
    },
  });
  return { clientId: client.id, created: true };
}

export async function sendQuote(
  user: Actor,
  quoteId: string,
  ctx: Ctx = {},
): Promise<ActionResult<{ emailedTo: string }>> {
  if (!can(user, "leads.edit") || !z.uuid().safeParse(quoteId).success)
    return { ok: false, error: "You don't have permission to send quotes." };
  const now = ctx.now ?? new Date();
  const q = await db.quote.findFirst({
    where: { id: quoteId, deletedAt: null },
    include: { lines: true, lead: true, client: { select: { email: true, displayName: true } } },
  });
  if (!q) return { ok: false, error: "Quote not found." };
  if (q.status !== "DRAFT")
    return { ok: false, error: "This version was already sent. Revise it to send a new version." };
  const problems = sendProblems(q, q.lead, now);
  if (problems.length) return { ok: false, error: problems.join(" ") };

  let result: { clientId: string; to: string };
  try {
    result = await db.$transaction(async (tx) => {
      let clientId = q.clientId;
      if (!clientId && q.lead) {
        const p = await ensureProspect(tx, q.lead, user.id);
        if ("error" in p) throw new SendError(p.error);
        clientId = p.clientId;
        await logAudit(
          {
            actor: { id: user.id },
            action: p.created ? "CREATE" : "UPDATE",
            entity: "Client",
            entityId: clientId,
            after: { status: "LEAD", fromLeadId: q.lead.id },
            ip: ctx.ip,
            userAgent: ctx.userAgent,
          },
          tx,
        );
      }
      const client = await tx.client.findUniqueOrThrow({
        where: { id: clientId! },
        select: { email: true },
      });
      const to = client.email ?? q.lead?.email;
      if (!to) throw new SendError("The client has no email address.");
      await tx.quote.updateMany({
        where: { number: q.number, id: { not: q.id }, status: { in: ["DRAFT", "SENT", "VIEWED"] } },
        data: { status: "SUPERSEDED" },
      });
      await tx.quote.update({
        where: { id: q.id },
        data: { status: "SENT", sentAt: now, clientId },
      });
      if (q.lead) {
        await tx.lead.update({
          where: { id: q.lead.id },
          data: {
            clientId,
            estimatedValueCents: q.totalCents,
            ...(["NEW", "CONTACTED", "WALKTHROUGH_BOOKED"].includes(q.lead.status)
              ? { status: "QUOTE_SENT" }
              : {}),
            ...(q.lead.firstRespondedAt ? {} : { firstRespondedAt: now }),
            ...(q.lead.ownerId ? {} : { ownerId: user.id }),
            activities: {
              create: {
                type: "EMAIL",
                actorId: user.id,
                occurredAt: now,
                body: `Quote ${quoteLabel(q)} sent to ${to} — ${formatCents(q.totalCents)}`,
                metadata: { quoteId: q.id },
              },
            },
          },
        });
      }
      await logAudit(
        {
          actor: { id: user.id },
          action: "UPDATE",
          entity: "Quote",
          entityId: q.id,
          before: { status: "DRAFT" },
          after: { status: "SENT", version: q.version, totalCents: q.totalCents, to },
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        tx,
      );
      return { clientId: clientId!, to };
    });
  } catch (err) {
    if (err instanceof SendError) return { ok: false, error: err.message };
    throw err;
  }

  const url = new URL(`/account/quotes/${q.id}`, env.NEXT_PUBLIC_APP_URL).toString();
  const first = q.lead?.firstName ?? q.client?.displayName ?? "there";
  const expires = q.expiresAt
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Toronto",
        month: "long",
        day: "numeric",
      }).format(q.expiresAt)
    : null;
  // Email through the notification engine (template "quote.sent"); delivery shows in the message log.
  await notify(
    "quote.sent",
    { email: result.to, name: first, clientId: result.clientId },
    {
      recipient: { firstName: first },
      quote: {
        number: quoteLabel(q),
        title: q.title,
        total: formatCents(q.totalCents),
        expiresOn: expires ?? "further notice",
        url,
      },
    },
    { entity: { type: "Quote", id: q.id }, dedupe: `${q.id}:v${q.version}` },
  ).catch((err: Error) => console.error("[quotes] notify failed:", err.message));
  return { ok: true, emailedTo: result.to };
}

class SendError extends Error {}
