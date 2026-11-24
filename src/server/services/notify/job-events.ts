/**
 * Job notifications through the engine: booking confirmed (+ .ics), 48 h / 24 h reminders (delayed
 * BullMQ checks + a 15-minute sweep, both re-checking lib/notify-rules reminderDue and deduped per
 * visit window), team on the way, job completed (+ report and invoice) and the rating request 2 h
 * after completion. Every function is best-effort: a failed notification never fails the action.
 */
import "server-only";

import { env } from "@/env";
import { buildIcs } from "@/lib/ics";
import { formatCents } from "@/lib/money";
import { isSameDay, reminderDue, reminderTimes, type ReminderKind } from "@/lib/notify-rules";
import { db } from "@/server/db";
import { enqueue } from "@/server/jobs/queues";
import { FREQUENCY_LABEL } from "@/server/services/pricing-engine";
import { formatWindow, TZ } from "@/server/services/pricing-time";

import { notify } from "./engine";

const app = (path: string) => new URL(path, env.NEXT_PUBLIC_APP_URL).toString();
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, ...o }).format(d);
const safe = async (label: string, fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (err) {
    console.error(`[notify] ${label} failed: ${(err as Error).message}`);
  }
};

async function loadJob(jobId: string) {
  return db.job.findUnique({
    where: { id: jobId },
    include: {
      service: { select: { name: true } },
      property: { select: { line1: true, line2: true, city: true, postalCode: true } },
      plan: { select: { rrule: true, priceCents: true } },
      invoice: { select: { number: true } },
      assignments: {
        where: { publishedAt: { not: null } },
        select: { staff: { select: { firstName: true, preferredName: true } } },
      },
    },
  });
}
type LoadedJob = NonNullable<Awaited<ReturnType<typeof loadJob>>>;

/** Variables every job template can use ({{job.date}}, {{job.window}} …). */
export function jobVars(j: LoadedJob, now = new Date()) {
  const team = j.assignments.map((a) => a.staff.preferredName ?? a.staff.firstName);
  return {
    number: `J-${j.number}`,
    date: fmt(j.windowStart, { weekday: "long", month: "long", day: "numeric" }),
    dayName: fmt(j.windowStart, { weekday: "long" }),
    window: formatWindow(j.windowStart, j.windowEnd),
    service: j.service.name,
    address: [j.property.line1, j.property.line2, `${j.property.city}, ON ${j.property.postalCode}`]
      .filter(Boolean)
      .join(", "),
    team:
      team.length > 1
        ? `${team.slice(0, -1).join(", ")} and ${team.at(-1)}`
        : (team[0] ?? "Your team"),
    frequency: FREQUENCY_LABEL[j.frequency as keyof typeof FREQUENCY_LABEL] ?? "One-time",
    hours: (j.estimatedMinutes / 60).toFixed(1).replace(/\.0$/, ""),
    teamSize: j.teamSize,
    total: formatCents(j.totalCents),
    planNote: j.plan
      ? ` (this visit). Following visits: ${formatCents(j.plan.priceCents)} each, charged after each clean.`
      : "",
    reportUrl: app(`/account/bookings/${j.id}`),
    rateUrl: app(`/account/bookings/${j.id}`),
    isToday: isSameDay(j.windowStart, now),
  };
}

/** Booking confirmed: email (with calendar invite) + SMS; then the reminders are scheduled. */
export async function notifyBookingConfirmed(jobId: string) {
  await safe("booking.confirmed", async () => {
    const j = await loadJob(jobId);
    if (!j) return;
    const policy = (await db.setting.findUnique({ where: { key: "policy.cancellation" } }))
      ?.value as { windowHours?: number } | undefined;
    const vars = jobVars(j);
    const ics = buildIcs({
      uid: `${j.id}@brightnest`,
      start: j.windowStart,
      end: new Date(j.windowStart.getTime() + Math.max(j.estimatedMinutes, 120) * 60_000),
      summary: `Brightnest: ${j.service.name}`,
      description: `Arrival window ${vars.window}. Booking ${vars.number}. Manage: ${app("/account")}`,
      location: vars.address,
      url: app("/account"),
      rrule: j.plan?.rrule,
    });
    await notify(
      "booking.confirmed",
      { client: j.clientId },
      { job: vars, policy: { freeHours: policy?.windowHours ?? 48 } },
      {
        entity: { type: "Job", id: j.id },
        dedupe: j.id,
        attachments: [
          {
            filename: "brightnest-booking.ics",
            content: ics,
            contentType: "text/calendar; charset=utf-8; method=PUBLISH",
          },
        ],
      },
    );
    await scheduleReminders(j.id);
  });
}

/** Delayed checks at 48 h and 24 h before the window (ids include the window, so a reschedule re-plans). */
export async function scheduleReminders(jobId: string, now = new Date()) {
  const j = await db.job.findUnique({ where: { id: jobId }, select: { windowStart: true } });
  if (!j) return 0;
  let n = 0;
  for (const r of reminderTimes(j.windowStart)) {
    const delay = r.at.getTime() - now.getTime();
    if (delay <= 0) continue;
    if (
      await enqueue(
        "notify.reminder",
        { jobId, kind: r.kind, windowStart: j.windowStart.toISOString() },
        { jobId: `rem-${jobId}-${r.kind}-${j.windowStart.getTime()}`, delay },
      )
    )
      n++;
  }
  return n;
}

/** Send the reminder for this visit if it's due now (no-op otherwise; deduped per window). */
export async function sendDueReminder(
  jobId: string,
  now = new Date(),
): Promise<ReminderKind | null> {
  const j = await loadJob(jobId);
  if (!j || j.deletedAt) return null;
  const kind = reminderDue(j, now);
  if (!kind) return null;
  const changeBy = new Date(j.windowStart.getTime() - 48 * 3_600_000);
  await notify(
    `booking.reminder_${kind}`,
    { client: j.clientId },
    {
      job: {
        ...jobVars(j, now),
        changeDeadline: fmt(changeBy, { weekday: "long", hour: "numeric", minute: "2-digit" }),
      },
    },
    { entity: { type: "Job", id: j.id }, dedupe: `${j.id}:${j.windowStart.toISOString()}`, now },
  );
  return kind;
}

/** Worker (every 15 min): reminders for visits in the next 48 h that haven't had theirs yet. */
export async function remindersSweep(now = new Date()) {
  const jobs = await db.job.findMany({
    where: {
      deletedAt: null,
      status: { in: ["CONFIRMED", "SCHEDULED"] },
      windowStart: { gt: now, lte: new Date(now.getTime() + 48 * 3_600_000) },
    },
    select: { id: true },
    take: 2000,
  });
  let sent = 0;
  for (const j of jobs) if (await sendDueReminder(j.id, now).catch(() => null)) sent++;
  return { checked: jobs.length, sent };
}

/** "I'm on my way" (same-day update: allowed during SMS quiet hours). Returns texts queued. */
export async function notifyOnTheWay(jobId: string, etaMinutes: number, now = new Date()) {
  let ids: string[] = [];
  await safe("job.on_the_way", async () => {
    const j = await loadJob(jobId);
    if (!j) return;
    const eta = fmt(new Date(now.getTime() + etaMinutes * 60_000), {
      hour: "numeric",
      minute: "2-digit",
    });
    ids = await notify(
      "job.on_the_way",
      { client: j.clientId },
      { job: { ...jobVars(j, now), eta } },
      {
        entity: { type: "Job", id: j.id },
        dedupe: `${j.id}:${now.toISOString().slice(0, 13)}`,
        now,
      },
    );
  });
  return await db.notification.count({
    where: { id: { in: ids }, status: { in: ["QUEUED", "SENT", "DELIVERED"] } },
  });
}

/** Visit done: report + invoice email now, rating request 2 h later. */
export async function notifyJobCompleted(jobId: string, now = new Date()) {
  await safe("job.completed", async () => {
    const j = await loadJob(jobId);
    if (!j || j.isReclean) return;
    const vars = {
      ...jobVars(j, now),
      invoiceNote: j.invoice ? ` and invoice ${j.invoice.number} is in your account` : "",
    };
    await notify(
      "job.completed",
      { client: j.clientId },
      { job: vars },
      { entity: { type: "Job", id: j.id }, dedupe: j.id, now },
    );
    await notify(
      "job.rating_request",
      { client: j.clientId },
      { job: vars },
      {
        entity: { type: "Job", id: j.id },
        dedupe: j.id,
        sendAt: new Date((j.completedAt ?? now).getTime() + 2 * 3_600_000),
        now,
      },
    );
  });
  await emitJobEvent("job.completed", jobId);
}

/** Worker (daily): sent quotes expiring within 2 days get one reminder each (per version). */
export async function quoteExpiringSweep(now = new Date()) {
  const quotes = await db.quote.findMany({
    where: {
      deletedAt: null,
      status: { in: ["SENT", "VIEWED"] },
      expiresAt: { gt: now, lte: new Date(now.getTime() + 2 * 86_400_000) },
    },
    select: {
      id: true,
      number: true,
      version: true,
      title: true,
      totalCents: true,
      expiresAt: true,
      clientId: true,
      lead: { select: { email: true, firstName: true } },
    },
  });
  let sent = 0;
  for (const q of quotes) {
    const data = {
      quote: {
        number: q.version > 1 ? `${q.number} v${q.version}` : q.number,
        title: q.title,
        total: formatCents(q.totalCents),
        expiresOn: fmt(q.expiresAt!, { month: "long", day: "numeric" }),
        url: app(`/account/quotes/${q.id}`),
      },
    };
    const to = q.clientId
      ? { client: q.clientId }
      : q.lead?.email
        ? { email: q.lead.email, name: q.lead.firstName }
        : null;
    if (!to) continue;
    if (
      (
        await notify("quote.expiring", to, data, {
          entity: { type: "Quote", id: q.id },
          dedupe: `${q.id}:v${q.version}`,
          now,
        }).catch(() => [])
      ).length
    )
      sent++;
  }
  return { checked: quotes.length, sent };
}

/** Outgoing-webhook payload for a job (ids and money only; no access codes or contact details). */
export async function emitJobEvent(
  event: "booking.created" | "booking.confirmed" | "booking.cancelled" | "job.completed",
  jobId: string,
) {
  const { emitEvent } = await import("./webhooks-out");
  const j = await db.job.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      number: true,
      status: true,
      clientId: true,
      propertyId: true,
      serviceDate: true,
      windowStart: true,
      windowEnd: true,
      totalCents: true,
      frequency: true,
      service: { select: { slug: true, name: true } },
      completedAt: true,
      cancelReason: true,
    },
  });
  if (!j) return 0;
  return emitEvent(event, {
    jobId: j.id,
    number: `J-${j.number}`,
    status: j.status,
    clientId: j.clientId,
    propertyId: j.propertyId,
    service: j.service,
    frequency: j.frequency,
    serviceDate: j.serviceDate.toISOString().slice(0, 10),
    windowStart: j.windowStart.toISOString(),
    windowEnd: j.windowEnd.toISOString(),
    totalCents: j.totalCents,
    currency: "CAD",
    completedAt: j.completedAt?.toISOString() ?? null,
    cancelReason: j.cancelReason,
  });
}
