/**
 * Scheduled reports: a report + filters emailed as PDF weekly (previous Mon–Sun) or monthly
 * (previous month) at a Toronto hour to chosen users. Each slot is claimed once (ReportRun unique
 * scheduleId+slotAt), recipients are re-checked against the report's permission at send time
 * (someone who lost access is skipped), and labour-cost columns only go to financial viewers.
 * Worker "reports.scheduled" runs every 15 minutes.
 */
import "server-only";

import { z } from "zod";

import { env } from "@/env";
import { reportFilename } from "@/lib/reports/export";
import { formatValue } from "@/lib/reports/format";
import { REPORT_BY_KEY, cleanFilters } from "@/lib/reports/registry";
import { addDays, nextSendDay, rangeLabel, scheduleRange } from "@/lib/reports/range";
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { can } from "@/server/auth/can";
import { loadUserById } from "@/server/auth/session";
import { logAudit } from "@/server/services/audit";
import { renderEmail } from "@/server/services/notify/email-layout";
import { companyVars } from "@/server/services/notify/templates";
import { torontoMinuteToUtc, torontoYmd } from "@/server/services/pricing-time";

import { runReport } from "./index";
import { renderReportPdf } from "./pdf";

type Actor = { id: string };

export const scheduleSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Name the schedule").max(100),
  reportKey: z.string().refine((k) => REPORT_BY_KEY.has(k), "Choose a report"),
  params: z.record(z.string(), z.string()).default({}),
  frequency: z.enum(["WEEKLY", "MONTHLY"]),
  weekday: z.number().int().min(1).max(7).nullable().optional(),
  monthDay: z.number().int().min(1).max(28).nullable().optional(),
  hour: z.number().int().min(0).max(23).default(7),
  recipientIds: z.array(z.uuid()).min(1, "Choose at least one recipient").max(25),
  active: z.boolean().default(true),
});
export type ScheduleInput = z.input<typeof scheduleSchema>;

/** First send instant at or after `after`. */
export function nextRunAt(
  s: {
    frequency: "WEEKLY" | "MONTHLY";
    weekday?: number | null;
    monthDay?: number | null;
    hour: number;
  },
  after: Date,
): Date {
  let day = nextSendDay(s.frequency, torontoYmd(after), s);
  let at = torontoMinuteToUtc(day, s.hour * 60);
  if (at <= after) {
    day = nextSendDay(s.frequency, addDays(day, 1), s);
    at = torontoMinuteToUtc(day, s.hour * 60);
  }
  return at;
}

/** Users who may receive this report (admin users holding its permission). */
export async function eligibleRecipients(reportKey: string) {
  const def = REPORT_BY_KEY.get(reportKey);
  if (!def) return [];
  return db.user.findMany({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      AND: [
        {
          roles: {
            some: { role: { permissions: { some: { permission: { key: def.permission } } } } },
          },
        },
        {
          roles: {
            some: { role: { permissions: { some: { permission: { key: "admin.access" } } } } },
          },
        },
      ],
    },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });
}

export async function saveSchedule(actor: Actor, raw: ScheduleInput, now = new Date()) {
  const p = scheduleSchema.safeParse(raw);
  if (!p.success) return { ok: false as const, error: p.error.issues[0]!.message };
  const d = p.data;
  const def = REPORT_BY_KEY.get(d.reportKey)!;
  const allowed = new Set((await eligibleRecipients(d.reportKey)).map((u) => u.id));
  const bad = d.recipientIds.filter((id) => !allowed.has(id));
  if (bad.length)
    return {
      ok: false as const,
      error: "Some recipients can't see this report. Remove them or give them access first.",
    };
  const timing = {
    frequency: d.frequency,
    weekday: d.frequency === "WEEKLY" ? (d.weekday ?? 1) : null,
    monthDay: d.frequency === "MONTHLY" ? (d.monthDay ?? 1) : null,
    hour: d.hour,
  };
  const data = {
    name: d.name,
    reportKey: d.reportKey,
    params: cleanFilters(def, d.params),
    ...timing,
    recipientIds: [...new Set(d.recipientIds)],
    active: d.active,
    nextRunAt: nextRunAt(timing, now),
    lastError: null,
  };
  const row = d.id
    ? await db.reportSchedule.update({ where: { id: d.id }, data })
    : await db.reportSchedule.create({ data: { ...data, createdById: actor.id } });
  await logAudit({
    actor,
    action: d.id ? "UPDATE" : "CREATE",
    entity: "ReportSchedule",
    entityId: row.id,
    after: { reportKey: d.reportKey, frequency: d.frequency, recipients: data.recipientIds.length },
  });
  return { ok: true as const, id: row.id, nextRunAt: row.nextRunAt.toISOString() };
}

export async function deleteSchedule(actor: Actor, id: string) {
  await db.reportSchedule.update({ where: { id }, data: { deletedAt: new Date(), active: false } });
  await logAudit({ actor, action: "DELETE", entity: "ReportSchedule", entityId: id });
  return { ok: true as const };
}

export const listSchedules = () =>
  db.reportSchedule.findMany({
    where: { deletedAt: null },
    orderBy: { createdAt: "desc" },
    include: { runs: { orderBy: { createdAt: "desc" }, take: 3 } },
  });

/** Render + email one schedule for the period ending before `sendDay`. Returns who got it. */
async function deliver(
  s: {
    id: string;
    name: string;
    reportKey: string;
    params: unknown;
    frequency: "WEEKLY" | "MONTHLY";
    recipientIds: string[];
  },
  sendDay: string,
  now: Date,
) {
  const def = REPORT_BY_KEY.get(s.reportKey);
  if (!def) throw new Error("Unknown report");
  const range = scheduleRange(s.frequency, sendDay);
  const users = (await Promise.all(s.recipientIds.map((id) => loadUserById(id)))).filter(
    (u): u is NonNullable<typeof u> =>
      Boolean(u) && can(u, def.permission) && can(u, "admin.access"),
  );
  const company = await companyVars();
  const sentTo: string[] = [];
  // At most two renders: with and without money columns.
  for (const financial of [true, false]) {
    const group = users.filter((u) => can(u, "reports.financial") === financial);
    if (!group.length) continue;
    const run = await runReport({
      key: s.reportKey,
      params: (s.params ?? {}) as Record<string, string>,
      viewer: group[0]!,
      today: sendDay,
      range,
    });
    if (!run.ok) throw new Error(run.error);
    const pdf = await renderReportPdf(run.result, { company: company.name, now });
    const subject = `${s.name}: ${run.result.title}, ${rangeLabel(range)}`;
    const body = `Your ${s.frequency === "WEEKLY" ? "weekly" : "monthly"} report "${run.result.title}" for ${rangeLabel(range)} is attached as a PDF.\n\n${run.result.kpis
      .slice(0, 4)
      .map((k) => `${k.label}: ${formatValue(k.value, k.format)}`)
      .join("\n")}`;
    for (const u of group) {
      const { html, text } = await renderEmail({
        subject,
        body,
        cta: {
          label: "Open in Brightnest",
          url: `${env.NEXT_PUBLIC_APP_URL}/admin/reports/${s.reportKey}?from=${range.from}&to=${range.to}`,
        },
        company,
      });
      await sendEmail({
        to: u.email,
        subject,
        html,
        text,
        tag: "report",
        attachments: [
          {
            filename: reportFilename(s.reportKey, range.from, range.to, "pdf"),
            content: new Uint8Array(pdf),
            contentType: "application/pdf",
          },
        ],
      });
      sentTo.push(u.email);
    }
  }
  return { range, sentTo };
}

/** Worker tick: send every due schedule once per slot, then move it to its next slot. */
export async function runDueSchedules(now = new Date()) {
  const due = await db.reportSchedule.findMany({
    where: { active: true, deletedAt: null, nextRunAt: { lte: now } },
  });
  let sent = 0;
  for (const s of due) {
    const slotAt = s.nextRunAt;
    const next = nextRunAt(s, new Date(Math.max(now.getTime(), slotAt.getTime())));
    const sendDay = torontoYmd(slotAt);
    const claim = await db.reportRun
      .create({ data: { scheduleId: s.id, slotAt, fromYmd: "", toYmd: "", status: "SENDING" } })
      .catch(() => null);
    if (!claim) {
      await db.reportSchedule.update({ where: { id: s.id }, data: { nextRunAt: next } });
      continue;
    }
    try {
      const r = await deliver(s, sendDay, now);
      await db.reportRun.update({
        where: { id: claim.id },
        data: {
          status: r.sentTo.length ? "SENT" : "SKIPPED",
          fromYmd: r.range.from,
          toYmd: r.range.to,
          sentTo: r.sentTo,
        },
      });
      await db.reportSchedule.update({
        where: { id: s.id },
        data: {
          lastRunAt: now,
          nextRunAt: next,
          lastError: r.sentTo.length ? null : "No recipient can see this report any more",
        },
      });
      if (r.sentTo.length) sent++;
    } catch (err) {
      const msg = (err as Error).message.slice(0, 300);
      await db.reportRun.update({
        where: { id: claim.id },
        data: { status: "FAILED", error: msg },
      });
      await db.reportSchedule.update({
        where: { id: s.id },
        data: { lastError: msg, nextRunAt: next },
      });
    }
  }
  return { due: due.length, sent };
}

/** "Send now" from the schedules page: the most recent full period, outside the slot ledger. */
export async function sendScheduleNow(actor: Actor, id: string, now = new Date()) {
  const s = await db.reportSchedule.findFirst({ where: { id, deletedAt: null } });
  if (!s) return { ok: false as const, error: "Schedule not found." };
  try {
    const r = await deliver(s, torontoYmd(now), now);
    await logAudit({
      actor,
      action: "UPDATE",
      entity: "ReportSchedule",
      entityId: id,
      reason: `Sent now to ${r.sentTo.length}`,
    });
    return r.sentTo.length
      ? { ok: true as const, sentTo: r.sentTo }
      : { ok: false as const, error: "None of the recipients can see this report any more." };
  } catch (err) {
    return { ok: false as const, error: (err as Error).message };
  }
}
