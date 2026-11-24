import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, FileText } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatCents } from "@/lib/money";
import {
  AdjustmentForm,
  ApproveEntries,
  EditDecision,
  EditEntry,
  PeriodActions,
} from "@/components/admin/timesheets/timesheet-actions";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { getTimesheet, type EntryFlag } from "@/server/services/payroll";
import { exportTotals } from "@/server/services/payroll-export";

export const metadata = { title: "Timesheet" };

const FLAG: Record<EntryFlag, { label: string; tone: string }> = {
  missing_checkout: { label: "No check-out", tone: "bg-coral-tint text-coral" },
  geofence: { label: "Outside geofence", tone: "bg-coral-tint text-coral" },
  edit_pending: { label: "Edit awaiting approval", tone: "bg-sun-tint text-sun-ink" },
  manual_edit: { label: "Manual entry/edit", tone: "bg-sun-tint text-sun-ink" },
  near_overtime: { label: "Near 44 h", tone: "bg-sun-tint text-sun-ink" },
  overtime: { label: "Overtime", tone: "bg-coral-tint text-coral" },
};
const h = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
const t = (d: Date | null) =>
  d
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Toronto",
        hour: "numeric",
        minute: "2-digit",
      }).format(d)
    : "—";
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(d);
const range = (a: Date, b: Date) =>
  `${new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "long", day: "numeric" }).format(a)} – ${new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(b)}`;

export default async function TimesheetPage({ params }: { params: Promise<{ periodId: string }> }) {
  const user = await requirePermission("timesheets.view", { resource: "/admin/timesheets" });
  const sheet = await getTimesheet((await params).periodId);
  if (!sheet) notFound();
  const { period } = sheet;
  const totals = exportTotals(sheet);
  const canEdit = can(user, "timesheets.edit") && period.status === "OPEN";
  const flagged = sheet.rows.filter((r) => r.flags.some((f) => f !== "near_overtime")).length;

  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        <Link href="/admin/timesheets" className="hover:underline">
          Timesheets & payroll
        </Link>{" "}
        / <span className="text-ink-2">{range(period.startDate, period.endDate)}</span>
      </nav>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] leading-tight font-bold text-ink">
            Pay period {range(period.startDate, period.endDate)}
          </h1>
          <p className="mt-1 text-ink-2" data-period-status={period.status}>
            Status:{" "}
            <strong>
              {period.status === "EXPORTED" ? "Exported · locked" : period.status.toLowerCase()}
            </strong>{" "}
            · {totals.staff} people · {h(totals.regularMinutes)} regular ·{" "}
            {h(totals.overtimeMinutes)} overtime · gross {formatCents(totals.grossCents)}
            {flagged ? (
              <span className="ml-2 font-semibold text-coral">· {flagged} with flags</span>
            ) : null}
          </p>
          {sheet.holidays.length > 0 && (
            <p className="mt-1 text-sm text-ink-2">
              Public holidays this period:{" "}
              {sheet.holidays
                .map((x) => `${x.name} (${x.date.toISOString().slice(0, 10)})`)
                .join(", ")}{" "}
              — holiday pay is added for employees.
            </p>
          )}
        </div>
        {can(user, "timesheets.edit") && (
          <PeriodActions
            periodId={period.id}
            status={period.status}
            canExport={can(user, "payroll.export")}
          />
        )}
      </header>

      {period.exports.length > 0 && (
        <section
          aria-labelledby="exports-h"
          className="rounded-card-admin border border-line bg-surface p-4"
        >
          <h2 id="exports-h" className="mb-2 font-display text-base font-bold text-ink">
            Exports
          </h2>
          <ul className="flex flex-col gap-1 text-[15px]">
            {period.exports.map((e) => (
              <li key={e.id}>
                <a
                  className="font-semibold text-green underline"
                  href={`/admin/timesheets/exports/${e.id}`}
                >
                  {e.provider === "wagepoint" ? "Wagepoint import" : "Payroll CSV"}
                </a>{" "}
                ·{" "}
                {new Intl.DateTimeFormat("en-CA", {
                  timeZone: "America/Toronto",
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(e.createdAt)}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ul className="flex flex-col gap-3">
        {sheet.rows.map((r) => (
          <li key={r.staff.id}>
            <details
              className="group rounded-card-admin border border-line bg-surface"
              data-staff-sheet={r.staff.id}
            >
              <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-4 py-2 focus-visible:outline-2 focus-visible:outline-green">
                <span className="flex flex-col">
                  <span className="font-semibold text-ink">
                    {r.name}{" "}
                    <span className="font-normal text-ink-muted">
                      · {r.staff.employmentType === "CONTRACTOR" ? "Contractor" : "Employee"}
                      {r.rule ? ` · ${r.rule.name}` : " · no pay rule"}
                    </span>
                  </span>
                  <span className="text-sm text-ink-2">
                    {r.weeks.map((w) => `week of ${w.weekStart}: ${h(w.minutes)}`).join(" · ")}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  {r.flags.map((f) => (
                    <span
                      key={f}
                      className={cn("rounded-pill px-2 py-0.5 text-xs font-semibold", FLAG[f].tone)}
                      data-flag={f}
                    >
                      {FLAG[f].label}
                    </span>
                  ))}
                  {r.pending > 0 && (
                    <span className="rounded-pill bg-blue-tint px-2 py-0.5 text-xs font-semibold text-blue">
                      {r.pending} to approve
                    </span>
                  )}
                  <span className="font-semibold text-ink tabular-nums">
                    {r.pay ? formatCents(r.pay.totalCents) : "—"}
                  </span>
                </span>
              </summary>
              <div className="flex flex-col gap-4 border-t border-line p-4">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <caption className="sr-only">Time entries for {r.name}</caption>
                    <thead className="text-xs tracking-[0.06em] text-ink-muted uppercase">
                      <tr>
                        {["Day", "Visit", "In", "Out", "Break", "Hours", "GPS", "Status", ""].map(
                          (x) => (
                            <th key={x} scope="col" className="py-2 pr-3 font-semibold">
                              {x}
                            </th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {r.entries.map((e) => (
                        <tr key={e.id} data-entry={e.id}>
                          <td className="py-2 pr-3">{day(e.clockInAt)}</td>
                          <td className="pr-3">
                            {e.job ? `J-${e.job.number} ${e.job.client.displayName}` : "—"}
                          </td>
                          <td className="pr-3">{t(e.clockInAt)}</td>
                          <td className={cn("pr-3", !e.clockOutAt && "font-semibold text-coral")}>
                            {t(e.clockOutAt)}
                          </td>
                          <td className="pr-3">{e.breakMinutes} min</td>
                          <td className="pr-3 tabular-nums">
                            {e.minutes != null ? h(e.minutes) : "—"}
                          </td>
                          <td
                            className={cn(
                              "pr-3",
                              (e.clockInDistanceM ?? 0) > sheet.radius &&
                                "font-semibold text-coral",
                            )}
                          >
                            {e.clockInDistanceM != null ? `${e.clockInDistanceM} m` : "—"}
                          </td>
                          <td className="pr-3">
                            {e.status.toLowerCase()}
                            {e.correctionReason ? (
                              <span className="block text-xs text-ink-muted">
                                Edited: {e.correctionReason}
                              </span>
                            ) : null}
                            {e.editReason ? (
                              <span className="block text-xs text-sun-ink">
                                Requested: {e.editReason}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-1">
                            {canEdit &&
                              (e.editRequestedAt ? (
                                <EditDecision entryId={e.id} />
                              ) : (
                                <EditEntry
                                  entry={{
                                    id: e.id,
                                    clockInAt: e.clockInAt.toISOString(),
                                    clockOutAt: e.clockOutAt?.toISOString() ?? null,
                                    breakMinutes: e.breakMinutes,
                                  }}
                                />
                              ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {r.pay && (
                  <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
                    <dl className="flex flex-col gap-1 text-sm" aria-label={`Pay for ${r.name}`}>
                      {r.pay.lines.map((l, i) => (
                        <div key={i} className="flex justify-between gap-4">
                          <dt className="text-ink-2">
                            {l.label}
                            {l.minutes != null ? ` · ${h(l.minutes)} h` : ""}
                            {l.rateCents != null ? ` @ ${formatCents(l.rateCents)}` : ""}
                          </dt>
                          <dd className="tabular-nums">{formatCents(l.amountCents)}</dd>
                        </div>
                      ))}
                      <div className="flex justify-between border-t border-line pt-1 font-semibold">
                        <dt>
                          Gross{" "}
                          {r.pay.nonTaxableCents
                            ? `+ ${formatCents(r.pay.nonTaxableCents)} non-taxable`
                            : ""}
                        </dt>
                        <dd className="tabular-nums">{formatCents(r.pay.totalCents)}</dd>
                      </div>
                      {r.pending > 0 && (
                        <p className="flex items-center gap-1 text-xs text-sun-ink">
                          <AlertTriangle aria-hidden className="size-3.5" /> Pay shows approved
                          entries only.
                        </p>
                      )}
                    </dl>
                    <div className="flex flex-col items-start gap-2">
                      {canEdit && r.pending > 0 && (
                        <ApproveEntries
                          periodId={period.id}
                          staffId={r.staff.id}
                          label={`Approve ${r.name.split(" ")[0]}'s entries`}
                        />
                      )}
                      {r.staff.employmentType === "CONTRACTOR" &&
                        ["APPROVED", "EXPORTED"].includes(period.status) && (
                          <a
                            href={`/admin/timesheets/${period.id}/statements/${r.staff.id}`}
                            className="inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-green underline"
                          >
                            <FileText aria-hidden className="size-4" /> Contractor statement (PDF)
                          </a>
                        )}
                    </div>
                  </div>
                )}
              </div>
            </details>
          </li>
        ))}
        {!sheet.rows.length && (
          <li className="rounded-card-admin border border-line bg-surface p-8 text-center text-ink-2">
            No time entries in this period yet.
          </li>
        )}
      </ul>

      {canEdit && sheet.rows.length > 0 && (
        <section
          aria-labelledby="adj-h"
          className="rounded-card-admin border border-line bg-surface p-4"
        >
          <h2 id="adj-h" className="mb-3 font-display text-base font-bold text-ink">
            Bonuses, reimbursements and deductions
          </h2>
          <AdjustmentForm
            periodId={period.id}
            staff={sheet.rows.map((r) => ({ id: r.staff.id, name: r.name }))}
          />
          {period.adjustments.length > 0 && (
            <ul className="mt-3 text-sm text-ink-2">
              {period.adjustments.map((a) => (
                <li key={a.id}>
                  {sheet.rows.find((r) => r.staff.id === a.staffId)?.name}: {a.kind.toLowerCase()}{" "}
                  {formatCents(a.amountCents)} — {a.note}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
