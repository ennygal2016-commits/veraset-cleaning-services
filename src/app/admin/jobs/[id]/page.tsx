import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, MapPin, RefreshCw } from "lucide-react";

import { formatCents } from "@/lib/money";
import { label as statusLabel, SCHEDULABLE, type JobStatusValue } from "@/lib/job-status";
import { describeRule } from "@/lib/recurrence-rrule";
import { Card } from "@/components/admin/clients/card";
import { RevealAccess } from "@/components/admin/clients/reveal-access";
import {
  JobFieldsForm,
  PriceOverride,
  RecleanForm,
  StatusActions,
} from "@/components/admin/jobs/job-forms";
import { JobFieldReportCards } from "@/components/admin/jobs/job-field-report";
import { JobFiles } from "@/components/admin/jobs/job-files";
import { PlanActions } from "@/components/admin/jobs/plan-actions";
import { StatusChip } from "@/components/ui/status-chip";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { getJobDetail } from "@/server/services/jobs/detail";
import { getJobFieldReport } from "@/server/services/jobs/field-report";
import { addDaysYmd, formatWindow, torontoYmd } from "@/server/services/pricing-time";
import { torontoParts } from "@/server/services/scheduling";

export const metadata = { title: "Job" };
const when = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);
const stamp = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
const chipStatus = (s: string) => s.toLowerCase() as never;

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("jobs.view", { resource: "/admin/jobs" });
  const job = await getJobDetail((await params).id);
  if (!job) notFound();
  const canEdit = can(user, "jobs.edit");
  const [templates, addOns, field] = await Promise.all([
    db.checklistTemplate.findMany({
      where: { active: true, deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.addOn.findMany({
      where: { active: true, deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, priceCents: true },
    }),
    getJobFieldReport(job.id),
  ]);
  const status = job.status as JobStatusValue;
  const schedulable = (SCHEDULABLE as readonly string[]).includes(status);
  const done = ["COMPLETED", "INVOICED", "PAID"].includes(status);
  const ymd = torontoYmd(job.pendingWindowStart ?? job.windowStart);
  const preTax = job.subtotalCents - job.discountCents + job.surchargeCents;
  const override = (
    job.pricingSnapshot as { override?: { reason: string; preTaxCents: number } } | null
  )?.override;

  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        <Link href={`/admin/schedule?date=${ymd}`} className="hover:underline">
          Schedule
        </Link>{" "}
        / <span className="text-ink-2">J-{job.number}</span>
      </nav>
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-card-admin border border-line bg-surface p-5 shadow-card">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-[28px] leading-tight font-bold text-ink">
            J-{job.number} · {job.service.name}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-[15px] text-ink-2">
            <StatusChip kind="job" status={chipStatus(status)} />
            {job.isReclean && (
              <span className="inline-flex items-center gap-1 rounded-pill bg-sun-tint px-2.5 py-0.5 text-[13px] font-semibold text-sun-ink">
                <RefreshCw aria-hidden className="size-3.5" /> Re-clean
                {job.billable ? "" : " · not billed"}
              </span>
            )}
            <Link
              className="font-semibold text-green underline"
              href={`/admin/clients/${job.client.id}`}
            >
              {job.client.displayName}
            </Link>
            <span className="inline-flex items-center gap-1">
              <CalendarDays aria-hidden className="size-4" /> {when(job.windowStart)} ·{" "}
              {formatWindow(job.windowStart, job.windowEnd)}
            </span>
          </div>
          {job.pendingWindowStart && (
            <p className="text-sm font-semibold text-sun-ink">
              Draft: moving to {when(job.pendingWindowStart)} ·{" "}
              {formatWindow(job.pendingWindowStart, job.pendingWindowEnd ?? job.pendingWindowStart)}{" "}
              — publish from the schedule.
            </p>
          )}
          {job.cancelReason && <p className="text-sm text-coral">Cancelled: {job.cancelReason}</p>}
        </div>
        {canEdit && <StatusActions jobId={job.id} status={status} />}
      </header>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <Card
            title="Schedule"
            action={
              <Link
                href={`/admin/schedule?date=${ymd}`}
                className="text-sm font-semibold text-green underline"
              >
                Open on the board
              </Link>
            }
          >
            <dl className="grid grid-cols-[130px_1fr] gap-y-2 text-[15px]">
              <dt className="text-ink-muted">Arrival window</dt>
              <dd>
                {when(job.windowStart)}, {formatWindow(job.windowStart, job.windowEnd)}
              </dd>
              <dt className="text-ink-muted">On site</dt>
              <dd>
                {job.estimatedMinutes} min · team of {job.teamSize}
              </dd>
              <dt className="text-ink-muted">Team</dt>
              <dd>
                {job.assignments.length ? (
                  <ul>
                    {job.assignments.map((a) => (
                      <li key={a.id}>
                        {a.staff.preferredName ?? a.staff.firstName} {a.staff.lastName}
                        {a.role === "LEAD" ? " (lead)" : ""}
                        {a.draft === "ADD" ? (
                          <span className="text-sun-ink"> · draft</span>
                        ) : a.draft === "REMOVE" ? (
                          <span className="text-coral"> · removing</span>
                        ) : a.acknowledgedAt ? (
                          <span className="text-green-dark"> · acknowledged</span>
                        ) : a.publishedAt ? (
                          <span className="text-ink-muted"> · not yet acknowledged</span>
                        ) : null}
                        {a.overrideReason ? (
                          <span className="block text-xs text-ink-muted">
                            Override: {a.overrideReason}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="text-coral">Unassigned</span>
                )}
              </dd>
              {job.plan && (
                <>
                  <dt className="text-ink-muted">Plan</dt>
                  <dd>
                    {describeRule(job.plan.rrule, job.plan.startDate.toISOString().slice(0, 10))} ·{" "}
                    {job.plan.status.toLowerCase()}
                    {job.planException ? " · this visit edited individually" : ""}
                  </dd>
                </>
              )}
            </dl>
            {canEdit && job.plan && (
              <div className="mt-4 border-t border-line pt-4">
                <PlanActions
                  plan={{ id: job.plan.id, status: job.plan.status, frequency: job.plan.frequency }}
                  visit={{
                    jobId: job.id,
                    date: torontoYmd(job.windowStart),
                    windowStartMinute: torontoParts(job.windowStart).minute,
                    price: preTax / 100,
                    estimatedMinutes: job.estimatedMinutes,
                    editable: schedulable,
                  }}
                />
              </div>
            )}
          </Card>
          <Card title="Details">
            {canEdit ? (
              <JobFieldsForm
                jobId={job.id}
                templates={templates}
                addOns={addOns}
                locked={!schedulable}
                initial={{
                  checklistTemplateId: job.checklistTemplateId ?? "",
                  estimatedMinutes: job.estimatedMinutes,
                  teamSize: job.teamSize,
                  instructions: job.instructions ?? "",
                  internalNotes: job.internalNotes ?? "",
                  addOnIds: job.addOns.map((a) => a.addOnId),
                }}
              />
            ) : (
              <dl className="grid grid-cols-[130px_1fr] gap-y-2 text-[15px]">
                <dt className="text-ink-muted">Checklist</dt>
                <dd>{job.checklistTemplate?.name ?? "Service default"}</dd>
                <dt className="text-ink-muted">Instructions</dt>
                <dd>{job.instructions ?? "—"}</dd>
              </dl>
            )}
          </Card>
          <Card title="Timeline">
            <ol className="flex flex-col gap-3" aria-label="Status changes">
              {job.statusEvents.map((e) => (
                <li key={e.id} className="flex gap-3 text-[15px]">
                  <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full bg-green" />
                  <div>
                    <p className="font-semibold text-ink">
                      {e.fromStatus
                        ? `${statusLabel(e.fromStatus)} → ${statusLabel(e.toStatus)}`
                        : `Created as ${statusLabel(e.toStatus).toLowerCase()}`}
                    </p>
                    <p className="text-sm text-ink-muted">
                      {stamp(e.at)} · {e.actorType}
                      {e.reason ? ` · ${e.reason}` : ""}
                    </p>
                  </div>
                </li>
              ))}
              {!job.statusEvents.length && (
                <li className="text-sm text-ink-muted">No status changes recorded yet.</li>
              )}
            </ol>
          </Card>
          {field && <JobFieldReportCards report={field} />}
        </div>

        <div className="flex flex-col gap-5">
          <Card title="Price">
            <dl className="flex flex-col gap-1 text-[15px]">
              <div className="flex justify-between">
                <dt className="text-ink-2">Subtotal</dt>
                <dd>{formatCents(job.subtotalCents)}</dd>
              </div>
              {job.surchargeCents > 0 && (
                <div className="flex justify-between">
                  <dt className="text-ink-2">Surcharges</dt>
                  <dd>{formatCents(job.surchargeCents)}</dd>
                </div>
              )}
              {job.discountCents > 0 && (
                <div className="flex justify-between">
                  <dt className="text-ink-2">Discounts</dt>
                  <dd>{formatCents(-job.discountCents)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-ink-2">HST</dt>
                <dd>{formatCents(job.taxCents)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-1 font-bold">
                <dt>Total</dt>
                <dd>{formatCents(job.totalCents)}</dd>
              </div>
            </dl>
            {job.addOns.length > 0 && (
              <p className="mt-2 text-sm text-ink-2">
                Add-ons: {job.addOns.map((a) => a.addOn.name).join(", ")}
              </p>
            )}
            {override && (
              <p className="mt-2 text-sm text-ink-muted">Price overridden: {override.reason}</p>
            )}
            {job.invoice && (
              <p className="mt-2 text-sm">
                <Link className="text-green underline" href={`/admin/invoices/${job.invoice.id}`}>
                  {job.invoice.number}
                </Link>{" "}
                · {job.invoice.status.toLowerCase()}
              </p>
            )}
            {canEdit && can(user, "pricing.override") && !["INVOICED", "PAID"].includes(status) && (
              <div className="mt-3">
                <PriceOverride jobId={job.id} preTaxCents={preTax} />
              </div>
            )}
          </Card>
          <Card title="Property">
            <p className="flex items-start gap-1.5 text-[15px] text-ink">
              <MapPin aria-hidden className="mt-0.5 size-4 shrink-0" /> {job.property.line1}
              {job.property.line2 ? `, ${job.property.line2}` : ""}, {job.property.city}{" "}
              {job.property.postalCode}
              {job.property.zone ? ` · ${job.property.zone.name}` : ""}
            </p>
            {(job.property.hasPets || job.property.hazards) && (
              <p className="mt-1 text-sm text-ink-2">
                {[
                  job.property.hasPets && `Pets: ${job.property.petNotes ?? "yes"}`,
                  job.property.hazards && `Hazards: ${job.property.hazards}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
            <div className="mt-3">
              <RevealAccess
                propertyId={job.property.id}
                canReveal={can(user, "property.access.reveal") && can(user, "clients.view")}
                has={{
                  accessCode: Boolean(job.property.accessCodeEnc),
                  alarmCode: Boolean(job.property.alarmCodeEnc),
                  accessNotes: Boolean(job.property.accessNotesEnc),
                }}
              />
            </div>
          </Card>
          <Card title="Attachments">
            <JobFiles
              jobId={job.id}
              canEdit={canEdit}
              files={job.attachments.map((a) => ({
                id: a.id,
                name: a.name,
                sizeBytes: a.sizeBytes,
              }))}
            />
          </Card>
          <Card title="Re-cleans">
            {job.recleanOf && (
              <p className="text-[15px]">
                Re-clean of{" "}
                <Link
                  className="font-semibold text-green underline"
                  href={`/admin/jobs/${job.recleanOf.id}`}
                >
                  J-{job.recleanOf.number}
                </Link>
              </p>
            )}
            {job.recleans.length > 0 && (
              <ul className="text-[15px]">
                {job.recleans.map((r) => (
                  <li key={r.id}>
                    <Link
                      className="font-semibold text-green underline"
                      href={`/admin/jobs/${r.id}`}
                    >
                      J-{r.number}
                    </Link>{" "}
                    · {when(r.windowStart)} · {statusLabel(r.status).toLowerCase()}
                  </li>
                ))}
              </ul>
            )}
            {job.tickets.length > 0 && (
              <ul className="mt-2 text-sm text-ink-2">
                {job.tickets.map((t) => (
                  <li key={t.id}>
                    T-{t.number}: {t.subject}
                    {t.recleanJobId ? " · re-clean booked" : ""}
                  </li>
                ))}
              </ul>
            )}
            {canEdit && done && !job.isReclean && (
              <div className="mt-3 border-t border-line pt-3">
                <RecleanForm
                  jobId={job.id}
                  defaultDate={addDaysYmd(torontoYmd(new Date()), 1)}
                  tickets={job.tickets
                    .filter((t) => !t.recleanJobId)
                    .map((t) => ({ id: t.id, label: `T-${t.number}: ${t.subject}` }))}
                />
              </div>
            )}
            {!job.recleanOf && !job.recleans.length && !(canEdit && done) && (
              <p className="text-sm text-ink-muted">None.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
