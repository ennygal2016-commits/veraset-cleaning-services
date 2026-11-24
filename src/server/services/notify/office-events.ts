/**
 * Office- and staff-facing events through the engine: new lead, new ticket, low rating, late check-in,
 * documents expiring, low stock, payment problems. All best-effort (never fail the caller).
 */
import "server-only";

import { env } from "@/env";
import { CHANNEL_LABEL as TICKET_CHANNEL } from "@/lib/support";
import { db } from "@/server/db";
import { formatWindow } from "@/server/services/pricing-time";

import { notify } from "./engine";
import { emitEvent } from "./webhooks-out";

const app = (path: string) => new URL(path, env.NEXT_PUBLIC_APP_URL).toString();
const safe = async (label: string, fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (err) {
    console.error(`[notify] ${label} failed: ${(err as Error).message}`);
  }
};

export const notifyNewLead = (lead: {
  id: string;
  name: string;
  service: string;
  email?: string | null;
  phone?: string | null;
  source: string;
  message?: string | null;
}) =>
  safe("office.new_lead", async () => {
    await notify(
      "office.new_lead",
      { office: "leads.view" },
      {
        lead: {
          ...lead,
          email: lead.email ?? "—",
          phone: lead.phone ?? "—",
          message: lead.message ?? "",
          url: app(`/admin/leads/${lead.id}`),
        },
      },
      { entity: { type: "Lead", id: lead.id }, dedupe: lead.id },
    );
    await emitEvent("lead.created", {
      leadId: lead.id,
      service: lead.service,
      source: lead.source,
    });
  });

export const notifyNewTicket = (ticketId: string) =>
  safe("office.new_ticket", async () => {
    const t = await db.ticket.findUnique({
      where: { id: ticketId },
      select: {
        id: true,
        number: true,
        subject: true,
        channel: true,
        priority: true,
        contactName: true,
        contactPhone: true,
        contactEmail: true,
        client: { select: { displayName: true } },
        messages: { orderBy: { createdAt: "asc" }, take: 1, select: { body: true } },
      },
    });
    if (!t) return;
    await emitEvent("ticket.created", {
      ticketId: t.id,
      number: t.number,
      channel: t.channel,
      priority: t.priority,
    });
    await notify(
      "office.new_ticket",
      { office: "support.view" },
      {
        ticket: {
          number: t.number,
          subject: t.subject,
          from:
            t.client?.displayName ??
            t.contactName ??
            t.contactPhone ??
            t.contactEmail ??
            "Unknown sender",
          channel: TICKET_CHANNEL[t.channel as keyof typeof TICKET_CHANNEL] ?? t.channel,
          priority: t.priority.toLowerCase(),
          message: (t.messages[0]?.body ?? "").slice(0, 300),
          url: app(`/admin/support/${t.id}`),
        },
      },
      { entity: { type: "Ticket", id: t.id }, dedupe: t.id },
    );
  });

export const notifyLowRating = (a: {
  ticketId: string;
  jobId: string;
  jobNumber: number;
  client: string;
  stars: number;
  comment: string;
}) =>
  safe("office.low_rating", () =>
    notify(
      "office.low_rating",
      { office: "support.view" },
      {
        job: { number: `J-${a.jobNumber}`, client: a.client },
        rating: { stars: a.stars, comment: a.comment || "No comment" },
        ticket: { url: app(`/admin/support/${a.ticketId}`) },
      },
      { entity: { type: "Ticket", id: a.ticketId }, dedupe: a.jobId },
    ),
  );

export const notifyLateCheckin = (j: {
  id: string;
  number: number;
  client: string;
  windowStart: Date;
  windowEnd: Date;
  team: string;
}) =>
  safe("office.late_checkin", () =>
    notify(
      "office.late_checkin",
      { office: "schedule.edit" },
      {
        job: {
          number: `J-${j.number}`,
          client: j.client,
          window: formatWindow(j.windowStart, j.windowEnd),
          team: j.team,
        },
      },
      { entity: { type: "Job", id: j.id }, dedupe: j.id },
    ),
  );

export const notifyDocumentExpiring = (d: {
  id: string;
  staffId: string;
  staffName: string;
  name: string;
  expiresOn: string;
  step: string;
}) =>
  safe("document_expiring", async () => {
    await notify(
      "staff.document_expiring",
      { staff: d.staffId },
      { document: { name: d.name, expiresOn: d.expiresOn } },
      {
        entity: { type: "Staff", id: d.staffId },
        dedupe: `${d.id}:${d.step}`,
        href: "/staff/profile",
      },
    );
    await notify(
      "office.document_expiring",
      { office: "staff.edit" },
      {
        document: {
          name: d.name,
          expiresOn: d.expiresOn,
          staffName: d.staffName,
          url: app(`/admin/staff/${d.staffId}/documents`),
        },
      },
      { entity: { type: "Staff", id: d.staffId }, dedupe: `${d.id}:${d.step}` },
    );
  });

/** After stock moves: one email per low item per day (warehouse + office ≤ reorder point). */
export const notifyLowStock = (itemIds: string[], now = new Date()) =>
  safe("office.low_stock", async () => {
    const items = await db.inventoryItem.findMany({
      where: { id: { in: [...new Set(itemIds)] }, reorderPoint: { gt: 0 }, active: true },
      select: {
        id: true,
        name: true,
        sku: true,
        unit: true,
        reorderPoint: true,
        levels: {
          where: { location: { type: { not: "VAN" }, active: true } },
          select: { quantity: true },
        },
      },
    });
    for (const i of items) {
      const inStock = i.levels.reduce((s, l) => s + l.quantity, 0);
      if (inStock > i.reorderPoint) continue;
      await notify(
        "office.low_stock",
        { office: "inventory.edit" },
        {
          item: {
            name: i.name,
            sku: i.sku,
            unit: i.unit,
            inStock,
            reorderPoint: i.reorderPoint,
            url: app(`/admin/inventory/${i.id}`),
          },
        },
        { dedupe: `${i.id}:${now.toISOString().slice(0, 10)}`, now },
      );
    }
  });

export const notifyPaymentProblem = (p: {
  invoiceId: string;
  invoiceNumber: string;
  client: string;
  balance: string;
  title: string;
  detail: string;
  dedupe: string;
}) =>
  safe("office.payment_problem", () =>
    notify(
      "office.payment_problem",
      { office: "invoices.edit" },
      {
        invoice: {
          number: p.invoiceNumber,
          balance: p.balance,
          adminUrl: app(`/admin/invoices/${p.invoiceId}`),
        },
        problem: { title: p.title, client: p.client, detail: p.detail },
      },
      { entity: { type: "Invoice", id: p.invoiceId }, dedupe: p.dedupe },
    ),
  );
