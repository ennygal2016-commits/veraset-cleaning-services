/**
 * Admin latency check (Phase 21): runs the data loaders behind the main admin screens against the
 * seeded database and reports p50/p95 per loader (uncached path — what a cache miss costs).
 * Fails when any p95 exceeds the budget.
 *
 *   pnpm perf:admin            (15 runs each, budget 500 ms)
 *   PERF_RUNS=30 PERF_BUDGET_MS=400 pnpm perf:admin
 */
import { db } from "@/server/db";
import { adminSearch } from "@/server/services/admin-search";
import {
  invoiceKpis,
  listInvoices,
  parseInvoiceFilters,
} from "@/server/services/billing/admin-invoices";
import { getActivity, getClientHeader } from "@/server/services/clients/profile";
import { listClients, parseClientFilters } from "@/server/services/clients/list";
import { getBoard, parseLeadFilters } from "@/server/services/crm/leads";
import { liveJobStatuses, loadDashboardUncached } from "@/server/services/dashboard";
import { getTimesheet, listPeriods } from "@/server/services/payroll";
import { getDayBoard, getWeekBoard } from "@/server/services/schedule-board";
import { listAudit } from "@/server/services/settings/audit-log";
import { listStaff, parseStaffFilters } from "@/server/services/staff/directory";
import { listInbox, parseInboxFilters } from "@/server/services/support/inbox";

const RUNS = Number(process.env.PERF_RUNS ?? 15);
const BUDGET = Number(process.env.PERF_BUDGET_MS ?? 500);
const pct = (xs: number[], p: number) =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)]!;

async function main() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(
    new Date(),
  );
  const owner = await db.user.findFirstOrThrow({
    where: { roles: { some: { role: { key: "OWNER" } } } },
    select: { id: true },
  });
  const ownerUser = {
    id: owner.id,
    permissions: new Set([
      "clients.view",
      "leads.view",
      "jobs.view",
      "invoices.view",
      "staff.view",
      "support.view",
      "admin.access",
    ]),
  } as never;
  const client = await db.client.findFirstOrThrow({
    where: { deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  const period = (await listPeriods())[0];
  const counts = await Promise.all([
    db.client.count(),
    db.job.count(),
    db.invoice.count(),
    db.lead.count(),
    db.auditLog.count(),
    db.ticket.count(),
  ]);
  console.log(
    `Seed load: ${counts[0]} clients, ${counts[1]} jobs, ${counts[2]} invoices, ${counts[3]} leads, ${counts[4]} audit rows, ${counts[5]} tickets\n`,
  );

  const cases: [string, () => Promise<unknown>][] = [
    ["dashboard (week, uncached)", () => loadDashboardUncached("week")],
    ["dashboard live statuses", () => liveJobStatuses()],
    ["search 'pri'", () => adminSearch(ownerUser, "pri")],
    ["clients list", () => listClients(parseClientFilters({}))],
    [
      "client header + activity",
      () => Promise.all([getClientHeader(client.id), getActivity(client.id)]),
    ],
    ["leads board", () => getBoard(parseLeadFilters({}))],
    ["schedule day board", () => getDayBoard(today)],
    ["schedule week board", () => getWeekBoard(today)],
    [
      "invoices list + KPIs",
      () => Promise.all([listInvoices(parseInvoiceFilters({})), invoiceKpis()]),
    ],
    ["staff directory", () => listStaff(parseStaffFilters({}))],
    ["support inbox", () => listInbox(parseInboxFilters({}), owner.id)],
    ["audit log page", () => listAudit({ page: 1 })],
    ...(period
      ? [["timesheet period", () => getTimesheet(period.id)] as [string, () => Promise<unknown>]]
      : []),
  ];

  const rows: { name: string; p50: number; p95: number; max: number }[] = [];
  for (const [name, fn] of cases) {
    await fn(); // warm the connection pool / query plans
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const t = performance.now();
      await fn();
      times.push(performance.now() - t);
    }
    rows.push({ name, p50: pct(times, 50), p95: pct(times, 95), max: Math.max(...times) });
  }
  const w = Math.max(...rows.map((r) => r.name.length));
  for (const r of rows)
    console.log(
      `${r.p95 > BUDGET ? "✗" : "✓"} ${r.name.padEnd(w)}  p50 ${r.p50.toFixed(0).padStart(4)} ms   p95 ${r.p95.toFixed(0).padStart(4)} ms   max ${r.max.toFixed(0).padStart(4)} ms`,
    );
  const slow = rows.filter((r) => r.p95 > BUDGET);
  await db.$disconnect();
  if (slow.length) {
    console.error(`\n${slow.length} loader(s) over the ${BUDGET} ms p95 budget.`);
    process.exit(1);
  }
  console.log(`\nAll ${rows.length} admin loaders under ${BUDGET} ms p95 (${RUNS} runs each).`);
}

void main();
