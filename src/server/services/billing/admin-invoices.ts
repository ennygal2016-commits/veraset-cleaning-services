/** Office reads for Invoices & payments: filtered list, KPI cards, drawer detail, AR ageing. */
import "server-only";

import type { InvoiceStatus, Prisma } from "@prisma/client";

import { ageingReport, daysOverdue } from "@/lib/billing/dunning";
import { balanceOf, dbDay, ymdOf } from "@/lib/billing/invoice-math";
import { db } from "@/server/db";
import { torontoYmd } from "@/server/services/pricing-time";

import { COUNTED } from "./payments";

export const CHIPS = {
  all: "All",
  draft: "Drafts",
  open: "Open",
  overdue: "Overdue",
  partial: "Partially paid",
  paid: "Paid",
  void: "Void & refunded",
} as const;
export type Chip = keyof typeof CHIPS;
const CHIP_STATUS: Record<Exclude<Chip, "all">, InvoiceStatus[]> = {
  draft: ["DRAFT"],
  open: ["SENT", "PARTIAL", "OVERDUE"],
  overdue: ["OVERDUE"],
  partial: ["PARTIAL"],
  paid: ["PAID"],
  void: ["VOID", "REFUNDED"],
};

export type InvoiceFilters = {
  chip: Chip;
  q?: string;
  from?: string;
  to?: string;
  autopay?: "on" | "off";
};
const ymd = (v: unknown) =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;

export function parseInvoiceFilters(
  sp: Record<string, string | string[] | undefined>,
): InvoiceFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) as string | undefined;
  const chip = one("chip");
  const autopay = one("autopay");
  return {
    chip: chip && chip in CHIPS ? (chip as Chip) : "all",
    q: one("q")?.trim().slice(0, 80) || undefined,
    from: ymd(one("from")),
    to: ymd(one("to")),
    autopay: autopay === "on" || autopay === "off" ? autopay : undefined,
  };
}

export function filterQuery(f: InvoiceFilters, chip: Chip = f.chip) {
  const q = new URLSearchParams();
  if (chip !== "all") q.set("chip", chip);
  if (f.q) q.set("q", f.q);
  if (f.from) q.set("from", f.from);
  if (f.to) q.set("to", f.to);
  if (f.autopay) q.set("autopay", f.autopay);
  return q.toString();
}

function where(f: InvoiceFilters, chip: Chip = f.chip): Prisma.InvoiceWhereInput {
  const and: Prisma.InvoiceWhereInput[] = [{ deletedAt: null }];
  if (chip !== "all") and.push({ status: { in: CHIP_STATUS[chip] } });
  if (f.from) and.push({ issueDate: { gte: dbDay(f.from) } });
  if (f.to) and.push({ issueDate: { lte: dbDay(f.to) } });
  if (f.autopay) and.push({ client: { autoPay: f.autopay === "on" } });
  if (f.q) {
    const digits = f.q.replace(/\D/g, "");
    and.push({
      OR: [
        { number: { contains: f.q, mode: "insensitive" } },
        ...(digits ? [{ number: { endsWith: digits } }] : []),
        { client: { displayName: { contains: f.q, mode: "insensitive" } } },
        { client: { companyName: { contains: f.q, mode: "insensitive" } } },
        { client: { email: { contains: f.q, mode: "insensitive" } } },
      ],
    });
  }
  return { AND: and };
}

export const LIST_LIMIT = 500;

export async function listInvoices(f: InvoiceFilters, now = new Date()) {
  const today = torontoYmd(now);
  const [rows, counts] = await Promise.all([
    db.invoice.findMany({
      where: where(f),
      orderBy: [{ issueDate: "desc" }, { number: "desc" }],
      take: LIST_LIMIT,
      select: {
        id: true,
        number: true,
        status: true,
        issueDate: true,
        dueDate: true,
        totalCents: true,
        amountPaidCents: true,
        creditedCents: true,
        reminderCount: true,
        periodStart: true,
        lastChargeError: true,
        client: { select: { id: true, displayName: true, companyName: true, autoPay: true } },
      },
    }),
    Promise.all(
      (Object.keys(CHIPS) as Chip[]).map(
        async (c) => [c, await db.invoice.count({ where: where(f, c) })] as const,
      ),
    ),
  ]);
  const sync = await db.syncRecord.findMany({
    where: { entity: "Invoice", entityId: { in: rows.map((r) => r.id) } },
    select: { entityId: true, status: true },
  });
  const syncBy = new Map(sync.map((s) => [s.entityId, s.status]));
  return {
    counts: Object.fromEntries(counts) as Record<Chip, number>,
    rows: rows.map((r) => ({
      id: r.id,
      number: r.number,
      status: r.status,
      clientId: r.client.id,
      client: r.client.companyName ?? r.client.displayName,
      autoPay: r.client.autoPay,
      issueDate: ymdOf(r.issueDate),
      dueDate: ymdOf(r.dueDate),
      monthly: Boolean(r.periodStart),
      totalCents: r.totalCents,
      balanceCents: ["VOID", "REFUNDED", "DRAFT"].includes(r.status) ? 0 : balanceOf(r),
      daysOverdue: ["SENT", "PARTIAL", "OVERDUE"].includes(r.status)
        ? daysOverdue(ymdOf(r.dueDate), today)
        : 0,
      reminders: r.reminderCount,
      chargeError: r.lastChargeError,
      sync: syncBy.get(r.id) ?? null,
    })),
  };
}
export type InvoiceRow = Awaited<ReturnType<typeof listInvoices>>["rows"][number];

/** KPI cards: collected this month, outstanding, overdue, average days to paid (90 days), clients on auto-pay. */
export async function invoiceKpis(now = new Date()) {
  const today = torontoYmd(now);
  const monthStart = new Date(`${today.slice(0, 7)}-01T05:00:00Z`);
  const [payments, refunds, open, paid, clients] = await Promise.all([
    db.payment.aggregate({
      where: {
        status: { in: COUNTED },
        invoiceId: { not: null },
        isTip: false,
        receivedAt: { gte: monthStart },
      },
      _sum: { amountCents: true },
    }),
    db.refund.aggregate({
      where: { status: "SUCCEEDED", refundedAt: { gte: monthStart } },
      _sum: { amountCents: true },
    }),
    db.invoice.findMany({
      where: { deletedAt: null, status: { in: ["SENT", "PARTIAL", "OVERDUE"] } },
      select: { totalCents: true, amountPaidCents: true, creditedCents: true, dueDate: true },
    }),
    db.invoice.findMany({
      where: {
        deletedAt: null,
        status: "PAID",
        paidAt: { gte: new Date(now.getTime() - 90 * 86_400_000) },
      },
      select: { issueDate: true, paidAt: true },
    }),
    db.client.groupBy({
      by: ["autoPay"],
      where: { deletedAt: null, status: "ACTIVE" },
      _count: true,
    }),
  ]);
  const outstanding = open.reduce((s, i) => s + balanceOf(i), 0);
  const overdue = open
    .filter((i) => ymdOf(i.dueDate) < today)
    .reduce((s, i) => s + balanceOf(i), 0);
  const days = paid.map((p) =>
    Math.max(0, (p.paidAt!.getTime() - p.issueDate.getTime()) / 86_400_000),
  );
  const active = clients.reduce((s, c) => s + c._count, 0);
  const auto = clients.find((c) => c.autoPay)?._count ?? 0;
  return {
    collectedCents: (payments._sum.amountCents ?? 0) - (refunds._sum.amountCents ?? 0),
    outstandingCents: outstanding,
    openCount: open.length,
    overdueCents: overdue,
    overdueCount: open.filter((i) => ymdOf(i.dueDate) < today).length,
    avgDaysToPaid: days.length
      ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10
      : null,
    paidCount: days.length,
    autoPayPct: active ? Math.round((auto / active) * 100) : 0,
    autoPayClients: auto,
  };
}

export async function invoiceDetail(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const inv = await db.invoice.findFirst({
    where: { id, deletedAt: null },
    include: {
      client: {
        select: {
          id: true,
          number: true,
          displayName: true,
          companyName: true,
          email: true,
          phone: true,
          autoPay: true,
          stripeCustomerId: true,
          creditBalanceCents: true,
          paymentTermsDays: true,
        },
      },
      lines: {
        orderBy: { sortOrder: "asc" },
        include: { job: { select: { id: true, number: true } } },
      },
      payments: {
        orderBy: { createdAt: "asc" },
        include: { refunds: { orderBy: { createdAt: "asc" } } },
      },
      creditNotes: { orderBy: { createdAt: "asc" } },
      promo: { select: { code: true } },
    },
  });
  if (!inv) return null;
  const ids = [
    inv.id,
    inv.clientId,
    ...inv.payments.map((p) => p.id),
    ...inv.payments.flatMap((p) => p.refunds.map((r) => r.id)),
    ...inv.creditNotes.map((c) => c.id),
  ];
  const [sync, history] = await Promise.all([
    db.syncRecord.findMany({
      where: { entityId: { in: ids } },
      select: {
        id: true,
        entity: true,
        entityId: true,
        status: true,
        lastError: true,
        syncedAt: true,
        attempts: true,
        externalId: true,
      },
    }),
    db.auditLog.findMany({
      where: { entityType: "Invoice", entityId: inv.id },
      orderBy: { createdAt: "desc" },
      take: 15,
      select: { id: true, createdAt: true, action: true, after: true, reason: true, actorId: true },
    }),
  ]);
  return {
    ...inv,
    balanceCents: ["VOID", "REFUNDED", "DRAFT"].includes(inv.status) ? 0 : balanceOf(inv),
    sync,
    history,
  };
}
export type InvoiceDetail = NonNullable<Awaited<ReturnType<typeof invoiceDetail>>>;

/** AR ageing as of today (Toronto), per client. */
export async function arAgeing(now = new Date()) {
  const today = torontoYmd(now);
  const open = await db.invoice.findMany({
    where: { deletedAt: null, status: { in: ["SENT", "PARTIAL", "OVERDUE"] } },
    select: {
      dueDate: true,
      totalCents: true,
      amountPaidCents: true,
      creditedCents: true,
      client: { select: { id: true, displayName: true, companyName: true } },
    },
  });
  return {
    asOf: today,
    ...ageingReport(
      open.map((i) => ({
        clientId: i.client.id,
        clientName: i.client.companyName ?? i.client.displayName,
        dueYmd: ymdOf(i.dueDate),
        balanceCents: balanceOf(i),
      })),
      today,
    ),
  };
}
