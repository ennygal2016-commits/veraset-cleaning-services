/**
 * Lead funnel for sales leads created in the range: how far each got (contacted → walkthrough →
 * quote sent → won, using the evidence each step leaves, not only the current status), conversion
 * by source, and cost per lead / per win when ad spend is entered for those months.
 */
import "server-only";

import type { LeadSource } from "@prisma/client";

import { bps } from "@/lib/reports/format";
import { LEAD_SOURCES } from "@/lib/reports/registry";
import { monthsIn, rangeLabel } from "@/lib/reports/range";
import type { ReportResult, Row } from "@/lib/reports/types";
import { db } from "@/server/db";

import { cachedReport, pgDate } from "./context";

const SOURCE_LABEL = new Map(LEAD_SOURCES);
const STAGES = ["NEW", "CONTACTED", "WALKTHROUGH_BOOKED", "QUOTE_SENT", "WON"] as const;

export const leadsReport = cachedReport("leads", async (input): Promise<ReportResult> => {
  const { from, to } = input.range;
  const start = new Date(`${from}T05:00:00Z`); // generous UTC bounds, then exact Toronto-day filter below
  const leads = await db.lead.findMany({
    where: {
      pipeline: "SALES",
      deletedAt: null,
      createdAt: {
        gte: new Date(start.getTime() - 86_400_000),
        lt: new Date(new Date(`${to}T05:00:00Z`).getTime() + 2 * 86_400_000),
      },
      ...(input.filters.source ? { source: input.filters.source as LeadSource } : {}),
    },
    select: {
      id: true,
      source: true,
      status: true,
      createdAt: true,
      firstRespondedAt: true,
      _count: { select: { walkthroughs: true, quotes: { where: { sentAt: { not: null } } } } },
    },
  });
  const day = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d);
  const inRange = leads.filter((l) => day(l.createdAt) >= from && day(l.createdAt) <= to);
  const rank = (s: string) => STAGES.indexOf(s as (typeof STAGES)[number]);
  const reached = (l: (typeof inRange)[number]) => ({
    contacted:
      Boolean(l.firstRespondedAt) ||
      rank(l.status) >= 1 ||
      l._count.walkthroughs > 0 ||
      l._count.quotes > 0,
    // Walkthroughs are optional (homes are quoted without one): only count a booked walkthrough.
    walkthrough: l._count.walkthroughs > 0 || l.status === "WALKTHROUGH_BOOKED",
    quoted: l._count.quotes > 0 || rank(l.status) >= 3,
    won: l.status === "WON",
  });
  const r = inRange.map((l) => ({ l, s: reached(l) }));
  const funnel = [
    { stage: "Leads", count: r.length },
    { stage: "Contacted", count: r.filter((x) => x.s.contacted).length },
    { stage: "Walkthrough booked", count: r.filter((x) => x.s.walkthrough).length },
    { stage: "Quote sent", count: r.filter((x) => x.s.quoted).length },
    { stage: "Won", count: r.filter((x) => x.s.won).length },
  ].map((f) => ({ ...f, ofLeads: bps(f.count, r.length) }));

  const months = monthsIn(input.range).map((m) => pgDate(m));
  const spend = await db.adSpend.findMany({
    where: {
      month: { in: months },
      ...(input.filters.source ? { source: input.filters.source as LeadSource } : {}),
    },
  });
  const spendBy = new Map<string, number>();
  for (const s of spend) spendBy.set(s.source, (spendBy.get(s.source) ?? 0) + s.amountCents);

  const sources = [...new Set([...r.map((x) => x.l.source), ...spendBy.keys()])];
  const rows: Row[] = sources
    .map((src) => {
      const mine = r.filter((x) => x.l.source === src);
      const won = mine.filter((x) => x.s.won).length;
      const cost = spendBy.get(src) ?? null;
      return {
        source: SOURCE_LABEL.get(src) ?? src,
        leads: mine.length,
        contacted: mine.filter((x) => x.s.contacted).length,
        quoted: mine.filter((x) => x.s.quoted).length,
        won,
        conversion: bps(won, mine.length),
        spend: cost,
        cpl: cost !== null && mine.length ? Math.round(cost / mine.length) : null,
        cpw: cost !== null && won ? Math.round(cost / won) : null,
      };
    })
    .sort((a, b) => b.leads - a.leads);
  const totalSpend = [...spendBy.values()].reduce((s, v) => s + v, 0);
  const won = funnel[4]!.count;
  return {
    title: "Lead funnel & sources",
    subtitle: `${rangeLabel(input.range)} · sales leads created in the range${input.filters.source ? ` · ${SOURCE_LABEL.get(input.filters.source)}` : ""}`,
    kpis: [
      { label: "Leads", value: r.length, format: "count" },
      { label: "Won", value: won, format: "count" },
      { label: "Conversion", value: bps(won, r.length), format: "pct" },
      {
        label: "Ad spend",
        value: spend.length ? totalSpend : null,
        format: "cents",
        hint: spend.length ? undefined : "Enter spend below",
      },
      {
        label: "Cost per lead",
        value: spend.length && r.length ? Math.round(totalSpend / r.length) : null,
        format: "cents",
      },
    ],
    chart: {
      kind: "hbar",
      x: "stage",
      series: [{ key: "count", label: "Leads", format: "count" }],
      data: funnel,
      yFormat: "count",
    },
    table: {
      columns: [
        { key: "source", label: "Source", format: "text" },
        { key: "leads", label: "Leads", format: "count", align: "right" },
        { key: "contacted", label: "Contacted", format: "count", align: "right" },
        { key: "quoted", label: "Quoted", format: "count", align: "right" },
        { key: "won", label: "Won", format: "count", align: "right" },
        { key: "conversion", label: "Conversion", format: "pct", align: "right" },
        { key: "spend", label: "Ad spend", format: "cents", align: "right" },
        { key: "cpl", label: "Cost / lead", format: "cents", align: "right" },
        { key: "cpw", label: "Cost / win", format: "cents", align: "right" },
      ],
      rows,
      totals: {
        source: "Total",
        leads: r.length,
        contacted: funnel[1]!.count,
        quoted: funnel[3]!.count,
        won,
        conversion: bps(won, r.length),
        spend: spend.length ? totalSpend : null,
        cpl: spend.length && r.length ? Math.round(totalSpend / r.length) : null,
        cpw: spend.length && won ? Math.round(totalSpend / won) : null,
      },
    },
    extra: {
      title: "Funnel",
      columns: [
        { key: "stage", label: "Stage", format: "text" },
        { key: "count", label: "Leads", format: "count", align: "right" },
        { key: "ofLeads", label: "% of leads", format: "pct", align: "right" },
      ],
      rows: funnel,
    },
    notes: [
      "A stage counts when the lead reached it (a call or email, a sent quote), even if it was later lost. Walkthroughs are optional, so that row can be lower than Quote sent. Ad spend covers the whole months the range touches.",
    ],
  } satisfies ReportResult;
});

export async function saveAdSpend(
  actor: { id: string },
  input: { month: string; source: string; amountCents: number; note?: string },
) {
  if (!/^\d{4}-\d{2}$/.test(input.month)) return { ok: false as const, error: "Choose a month." };
  if (!LEAD_SOURCES.some(([k]) => k === input.source))
    return { ok: false as const, error: "Choose a source." };
  if (
    !Number.isInteger(input.amountCents) ||
    input.amountCents < 0 ||
    input.amountCents > 100_000_000
  )
    return { ok: false as const, error: "Enter an amount." };
  const month = pgDate(`${input.month}-01`);
  const row = await db.adSpend.upsert({
    where: { month_source: { month, source: input.source as LeadSource } },
    update: { amountCents: input.amountCents, note: input.note?.slice(0, 200) || null },
    create: {
      month,
      source: input.source as LeadSource,
      amountCents: input.amountCents,
      note: input.note?.slice(0, 200) || null,
      createdById: actor.id,
    },
  });
  const { logAudit } = await import("@/server/services/audit");
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "AdSpend",
    entityId: row.id,
    after: { month: input.month, source: input.source, amountCents: input.amountCents },
  });
  return { ok: true as const };
}
