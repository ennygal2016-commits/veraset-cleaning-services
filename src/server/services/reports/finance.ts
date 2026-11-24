/**
 * Finance reports: receivables ageing (as of today), payments received, refunds, HST collected
 * (for the HST return: tax on invoices issued in the range less tax on credit notes issued in it)
 * and the payroll summary per pay period (approved entries, same engine as the timesheets).
 */
import "server-only";

import type { PaymentMethod } from "@prisma/client";

import { balanceOf } from "@/lib/billing/invoice-math";
import { ageingReport } from "@/lib/billing/dunning";
import { bps } from "@/lib/reports/format";
import { PAYMENT_METHODS } from "@/lib/reports/registry";
import { addDays, bucketOf, buckets, monthsIn, rangeLabel } from "@/lib/reports/range";
import type { ReportResult, Row } from "@/lib/reports/types";
import { db } from "@/server/db";
import { getTimesheet } from "@/server/services/payroll";
import { torontoMinuteToUtc } from "@/server/services/pricing-time";

import { cachedReport, granularityOf, pgDate, type ReportInput } from "./context";

const METHOD = new Map(PAYMENT_METHODS);
const NON_CASH = new Set(["ACCOUNT_CREDIT", "GIFT_CARD"]);
const tday = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d);
const instantRange = (input: ReportInput) => ({
  gte: torontoMinuteToUtc(input.range.from, 0),
  lt: torontoMinuteToUtc(addDays(input.range.to, 1), 0),
});

export const receivablesReport = cachedReport(
  "receivables",
  async (input): Promise<ReportResult> => {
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
    const a = ageingReport(
      open.map((i) => ({
        clientId: i.client.id,
        clientName: i.client.companyName ?? i.client.displayName,
        dueYmd: i.dueDate.toISOString().slice(0, 10),
        balanceCents: balanceOf(i),
      })),
      input.today,
    );
    const BUCKETS = [
      ["current", "Current"],
      ["d1_30", "1–30 days"],
      ["d31_60", "31–60 days"],
      ["d61_90", "61–90 days"],
      ["d90_plus", "90+ days"],
    ] as const;
    const t = a.totals as unknown as Record<string, number>;
    return {
      title: "Receivables ageing",
      subtitle: `As of ${rangeLabel({ from: input.today, to: input.today })} · open invoices`,
      kpis: [
        { label: "Outstanding", value: t.total ?? 0, format: "cents" },
        { label: "Overdue", value: (t.total ?? 0) - (t.current ?? 0), format: "cents" },
        { label: "Over 60 days", value: (t.d61_90 ?? 0) + (t.d90_plus ?? 0), format: "cents" },
        { label: "Open invoices", value: t.invoices ?? 0, format: "count" },
      ],
      chart: {
        kind: "bar",
        x: "bucket",
        series: [{ key: "amount", label: "Balance", format: "cents" }],
        data: BUCKETS.map(([k, l]) => ({ bucket: l, amount: t[k] ?? 0 })),
        yFormat: "cents",
      },
      table: {
        columns: [
          { key: "clientName", label: "Client", format: "text" },
          { key: "invoices", label: "Invoices", format: "count", align: "right" },
          ...BUCKETS.map(([k, l]) => ({
            key: k,
            label: l,
            format: "cents" as const,
            align: "right" as const,
          })),
          { key: "total", label: "Total", format: "cents", align: "right" },
        ],
        rows: (a.rows as unknown as Row[]).map((r) =>
          Object.fromEntries(Object.entries(r).filter(([k]) => k !== "clientId")),
        ),
        totals: { clientName: "Total", ...(a.totals as unknown as Row) },
      },
    } satisfies ReportResult;
  },
);

export const paymentsReport = cachedReport("payments", async (input): Promise<ReportResult> => {
  const g = granularityOf(input);
  const payments = await db.payment.findMany({
    where: {
      status: { in: ["SUCCEEDED", "PARTIALLY_REFUNDED", "REFUNDED"] },
      receivedAt: instantRange(input),
      ...(input.filters.method ? { method: input.filters.method as PaymentMethod } : {}),
    },
    select: { amountCents: true, method: true, receivedAt: true, isTip: true },
  });
  const methods = [...new Set(payments.map((p) => p.method))].sort(
    (a, b) =>
      PAYMENT_METHODS.findIndex(([k]) => k === a) - PAYMENT_METHODS.findIndex(([k]) => k === b),
  );
  const map = new Map(
    buckets(input.range, g).map((b) => [
      b.key,
      {
        period: b.label,
        total: 0,
        count: 0,
        ...Object.fromEntries(methods.map((m) => [m, 0])),
      } as Row,
    ]),
  );
  for (const p of payments) {
    const r = map.get(bucketOf(tday(p.receivedAt!), g));
    if (!r) continue;
    r[p.method] = (r[p.method] as number) + p.amountCents;
    r.total = (r.total as number) + p.amountCents;
    r.count = (r.count as number) + 1;
  }
  const sum = (f: (p: (typeof payments)[number]) => boolean) =>
    payments.filter(f).reduce((s, p) => s + p.amountCents, 0);
  const rows = [...map.values()];
  const series = methods
    .slice(0, 5)
    .map((m) => ({ key: m, label: METHOD.get(m) ?? m, format: "cents" as const }));
  return {
    title: "Payments",
    subtitle: `${rangeLabel(input.range)} · by received date${input.filters.method ? ` · ${METHOD.get(input.filters.method)}` : ""}`,
    kpis: [
      { label: "Received (all methods)", value: sum(() => true), format: "cents" },
      {
        label: "Cash received",
        value: sum((p) => !NON_CASH.has(p.method)),
        format: "cents",
        hint: "Excludes account credit and gift card redemptions",
      },
      { label: "Tips", value: sum((p) => p.isTip), format: "cents" },
      { label: "Payments", value: payments.length, format: "count" },
    ],
    chart: { kind: "stacked", x: "period", series, data: rows, yFormat: "cents" },
    table: {
      columns: [
        { key: "period", label: "Period", format: "text" },
        { key: "count", label: "Payments", format: "count", align: "right" },
        ...methods.map((m) => ({
          key: m,
          label: METHOD.get(m) ?? m,
          format: "cents" as const,
          align: "right" as const,
        })),
        { key: "total", label: "Total", format: "cents", align: "right" },
      ],
      rows,
      totals: {
        period: "Total",
        count: payments.length,
        ...Object.fromEntries(methods.map((m) => [m, sum((p) => p.method === m)])),
        total: sum(() => true),
      },
    },
    notes: [
      "Gross of refunds (see the Refunds report). Account credit and gift card payments move existing balances rather than new cash.",
    ],
  } satisfies ReportResult;
});

export const refundsReport = cachedReport("refunds", async (input): Promise<ReportResult> => {
  const refunds = await db.refund.findMany({
    where: {
      status: "SUCCEEDED",
      OR: [
        { refundedAt: instantRange(input) },
        { refundedAt: null, createdAt: instantRange(input) },
      ],
    },
    select: {
      amountCents: true,
      reason: true,
      refundedAt: true,
      createdAt: true,
      payment: {
        select: {
          method: true,
          invoice: { select: { number: true } },
          client: { select: { displayName: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  const byMethod = new Map<string, number>();
  for (const r of refunds)
    byMethod.set(r.payment.method, (byMethod.get(r.payment.method) ?? 0) + r.amountCents);
  const total = refunds.reduce((s, r) => s + r.amountCents, 0);
  const received = await db.payment.aggregate({
    where: {
      status: { in: ["SUCCEEDED", "PARTIALLY_REFUNDED", "REFUNDED"] },
      receivedAt: instantRange(input),
    },
    _sum: { amountCents: true },
  });
  return {
    title: "Refunds",
    subtitle: `${rangeLabel(input.range)} · successful refunds`,
    kpis: [
      { label: "Refunded", value: total, format: "cents" },
      { label: "Refunds", value: refunds.length, format: "count" },
      {
        label: "% of payments received",
        value: bps(total, received._sum.amountCents ?? 0),
        format: "pct",
      },
    ],
    chart: {
      kind: "hbar",
      x: "method",
      series: [{ key: "amount", label: "Refunded", format: "cents" }],
      data: [...byMethod.entries()].map(([m, amount]) => ({ method: METHOD.get(m) ?? m, amount })),
      yFormat: "cents",
    },
    table: {
      columns: [
        { key: "date", label: "Date", format: "text" },
        { key: "client", label: "Client", format: "text" },
        { key: "invoice", label: "Invoice", format: "text" },
        { key: "method", label: "Method", format: "text" },
        { key: "reason", label: "Reason", format: "text" },
        { key: "amount", label: "Amount", format: "cents", align: "right" },
      ],
      rows: refunds.map((r) => ({
        date: tday(r.refundedAt ?? r.createdAt),
        client: r.payment.client?.displayName ?? "—",
        invoice: r.payment.invoice?.number ?? "—",
        method: METHOD.get(r.payment.method) ?? r.payment.method,
        reason: r.reason ?? "",
        amount: r.amountCents,
      })),
      totals: {
        date: "Total",
        client: null,
        invoice: null,
        method: null,
        reason: null,
        amount: total,
      },
    },
  } satisfies ReportResult;
});

export const hstReport = cachedReport("hst", async (input): Promise<ReportResult> => {
  const [invoices, notes] = await Promise.all([
    db.invoice.findMany({
      where: {
        deletedAt: null,
        status: { notIn: ["DRAFT", "VOID"] },
        issueDate: { gte: pgDate(input.range.from), lte: pgDate(input.range.to) },
      },
      select: {
        issueDate: true,
        taxCents: true,
        subtotalCents: true,
        discountCents: true,
        lines: { select: { totalCents: true, taxable: true } },
      },
    }),
    db.creditNote.findMany({
      where: { status: { not: "VOID" }, createdAt: instantRange(input) },
      select: { createdAt: true, amountCents: true, taxCents: true },
    }),
  ]);
  const months = monthsIn(input.range);
  const map = new Map(
    months.map((m) => [
      m.slice(0, 7),
      {
        month: new Intl.DateTimeFormat("en-CA", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(`${m}T00:00:00Z`)),
        sales: 0,
        exempt: 0,
        hst: 0,
        cnTax: 0,
        net: 0,
      } as Record<string, number | string>,
    ]),
  );
  const add = (k: string, field: string, v: number) => {
    const r = map.get(k);
    if (r) r[field] = (r[field] as number) + v;
  };
  for (const i of invoices) {
    const k = i.issueDate.toISOString().slice(0, 7);
    const exempt = i.lines.filter((l) => !l.taxable).reduce((s, l) => s + l.totalCents, 0);
    add(k, "sales", i.subtotalCents - i.discountCents);
    add(k, "exempt", exempt);
    add(k, "hst", i.taxCents);
  }
  for (const c of notes) add(tday(c.createdAt).slice(0, 7), "cnTax", c.taxCents);
  const rows: Row[] = [...map.values()].map(
    (r) => ({ ...r, net: (r.hst as number) - (r.cnTax as number) }) as Row,
  );
  const tot = (k: string) => rows.reduce((s, r) => s + (r[k] as number), 0);
  return {
    title: "HST collected",
    subtitle: `${rangeLabel(input.range)} · invoices by issue date (accrual), credit notes by date issued`,
    kpis: [
      { label: "HST charged", value: tot("hst"), format: "cents" },
      { label: "HST on credit notes", value: tot("cnTax"), format: "cents" },
      {
        label: "Net HST collected",
        value: tot("net"),
        format: "cents",
        hint: "Line 105 before input tax credits",
      },
      { label: "Sales (before HST)", value: tot("sales"), format: "cents" },
    ],
    chart: {
      kind: "bar",
      x: "month",
      series: [{ key: "net", label: "Net HST", format: "cents" }],
      data: rows,
      yFormat: "cents",
    },
    table: {
      columns: [
        { key: "month", label: "Month", format: "text" },
        { key: "sales", label: "Sales before HST", format: "cents", align: "right" },
        { key: "exempt", label: "of which no-HST lines", format: "cents", align: "right" },
        { key: "hst", label: "HST charged", format: "cents", align: "right" },
        { key: "cnTax", label: "HST on credit notes", format: "cents", align: "right" },
        { key: "net", label: "Net HST", format: "cents", align: "right" },
      ],
      rows,
      totals: {
        month: "Total",
        sales: tot("sales"),
        exempt: tot("exempt"),
        hst: tot("hst"),
        cnTax: tot("cnTax"),
        net: tot("net"),
      },
    },
    notes: [
      "Input tax credits (HST you paid on purchases) aren't tracked here. Confirm figures with your accountant before filing.",
    ],
  } satisfies ReportResult;
});

export const payrollReport = cachedReport("payroll", async (input): Promise<ReportResult> => {
  const periods = await db.payPeriod.findMany({
    where: input.filters.periodId
      ? { id: input.filters.periodId }
      : { startDate: { lte: pgDate(input.range.to) }, endDate: { gte: pgDate(input.range.from) } },
    orderBy: { startDate: "asc" },
  });
  const STATUS: Record<string, string> = {
    OPEN: "Open",
    APPROVED: "Approved",
    EXPORTED: "Exported",
  };
  const one = periods.length === 1 && Boolean(input.filters.periodId);
  const rows: Row[] = [];
  const t = { staff: 0, regular: 0, overtime: 0, holiday: 0, gross: 0, nonTaxable: 0, total: 0 };
  for (const p of periods) {
    const ts = await getTimesheet(p.id);
    if (!ts) continue;
    const pr = ts.rows.filter(
      (r) => r.pay && r.pay.workedMinutes + r.pay.grossCents + r.pay.nonTaxableCents > 0,
    );
    const s = {
      staff: pr.length,
      regular: 0,
      overtime: 0,
      holiday: 0,
      gross: 0,
      nonTaxable: 0,
      total: 0,
    };
    for (const r of pr) {
      s.regular += r.pay!.regularMinutes;
      s.overtime += r.pay!.overtimeMinutes;
      s.holiday += r.pay!.holidayWorkedMinutes;
      s.gross += r.pay!.grossCents;
      s.nonTaxable += r.pay!.nonTaxableCents;
      s.total += r.pay!.totalCents;
      if (one)
        rows.push({
          name: r.name,
          type: r.staff.employmentType === "EMPLOYEE" ? "Employee" : "Contractor",
          regular: r.pay!.regularMinutes,
          overtime: r.pay!.overtimeMinutes,
          holiday: r.pay!.holidayWorkedMinutes,
          gross: r.pay!.grossCents,
          nonTaxable: r.pay!.nonTaxableCents,
          total: r.pay!.totalCents,
        });
    }
    for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += s[k];
    if (!one)
      rows.push({
        period: `${p.startDate.toISOString().slice(0, 10)} – ${p.endDate.toISOString().slice(0, 10)}`,
        status: STATUS[p.status] ?? p.status,
        ...s,
      });
  }
  const money = (key: string, label: string) => ({
    key,
    label,
    format: "cents" as const,
    align: "right" as const,
  });
  const hours = (key: string, label: string) => ({
    key,
    label,
    format: "hours" as const,
    align: "right" as const,
  });
  return {
    title: one ? "Payroll summary — one period" : "Payroll summary",
    subtitle: one
      ? `${periods[0]!.startDate.toISOString().slice(0, 10)} – ${periods[0]!.endDate.toISOString().slice(0, 10)} · approved entries`
      : `Pay periods overlapping ${rangeLabel(input.range)} · approved entries`,
    kpis: [
      { label: "Gross pay", value: t.gross, format: "cents" },
      { label: "Regular hours", value: t.regular, format: "hours" },
      { label: "Overtime hours", value: t.overtime, format: "hours" },
      { label: "Non-taxable (mileage, tips…)", value: t.nonTaxable, format: "cents" },
    ],
    chart: one
      ? {
          kind: "hbar",
          x: "name",
          series: [{ key: "gross", label: "Gross pay", format: "cents" }],
          data: rows,
          yFormat: "cents",
        }
      : {
          kind: "bar",
          x: "period",
          series: [{ key: "gross", label: "Gross pay", format: "cents" }],
          data: rows,
          yFormat: "cents",
        },
    table: one
      ? {
          columns: [
            { key: "name", label: "Name", format: "text" },
            { key: "type", label: "Type", format: "text" },
            hours("regular", "Regular"),
            hours("overtime", "Overtime"),
            hours("holiday", "Holiday worked"),
            money("gross", "Gross"),
            money("nonTaxable", "Non-taxable"),
            money("total", "Total"),
          ],
          rows,
          totals: { name: "Total", type: null, ...t },
        }
      : {
          columns: [
            { key: "period", label: "Pay period", format: "text" },
            { key: "status", label: "Status", format: "text" },
            { key: "staff", label: "People", format: "count", align: "right" },
            hours("regular", "Regular"),
            hours("overtime", "Overtime"),
            hours("holiday", "Holiday worked"),
            money("gross", "Gross"),
            money("nonTaxable", "Non-taxable"),
            money("total", "Total"),
          ],
          rows,
          totals: { period: "Total", status: null, ...t },
        },
    notes: ["Only approved time entries are paid. Pick one pay period to see each person."],
  } satisfies ReportResult;
});
