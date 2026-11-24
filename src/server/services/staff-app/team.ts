/**
 * Team lead extras in the staff app: the day's visits for everyone on the teams they lead (with
 * checklist progress), and supervisor inspections (pass/fail per checklist task → score 0–100).
 * Requires quality.edit (TEAM_LEAD role) and leadership of a team that's on the visit.
 */
import "server-only";

import { z } from "zod";

import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { addDaysYmd, torontoMinuteToUtc, torontoYmd } from "@/server/services/pricing-time";
import type { StaffResult } from "@/server/services/staff/time";

type Actor = Pick<AuthUser, "id" | "permissions">;

/** Staff ids on the teams this user leads (plus themselves). */
export async function ledStaff(userId: string) {
  const me = await db.staff.findUnique({
    where: { userId },
    select: {
      id: true,
      teams: {
        where: { isLead: true },
        select: { team: { select: { name: true, members: { select: { staffId: true } } } } },
      },
    },
  });
  if (!me) return null;
  const ids = new Set([me.id, ...me.teams.flatMap((t) => t.team.members.map((m) => m.staffId))]);
  return { meId: me.id, teamNames: me.teams.map((t) => t.team.name), staffIds: [...ids] };
}

export async function teamDay(user: Actor, day?: string, now = new Date()) {
  if (!can(user, "quality.edit")) return null;
  const led = await ledStaff(user.id);
  if (!led) return null;
  const ymd = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : torontoYmd(now);
  const jobs = await db.job.findMany({
    where: {
      deletedAt: null,
      status: { notIn: ["CANCELLED"] },
      windowStart: {
        gte: torontoMinuteToUtc(ymd, 0),
        lt: torontoMinuteToUtc(addDaysYmd(ymd, 1), 0),
      },
      assignments: { some: { staffId: { in: led.staffIds }, publishedAt: { not: null } } },
    },
    orderBy: { windowStart: "asc" },
    select: {
      id: true,
      number: true,
      status: true,
      windowStart: true,
      windowEnd: true,
      checkedInAt: true,
      service: { select: { name: true } },
      client: { select: { displayName: true } },
      property: { select: { line1: true, city: true } },
      assignments: {
        where: { publishedAt: { not: null } },
        select: {
          staffId: true,
          role: true,
          staff: { select: { firstName: true, preferredName: true } },
        },
      },
      checklistResults: {
        select: { id: true, room: true, label: true, status: true, assignedStaffId: true },
      },
      inspections: {
        where: { deletedAt: null },
        select: { id: true, score: true, inspectedAt: true },
      },
    },
  });
  return { day: ymd, teamNames: led.teamNames, jobs };
}

const inspectionSchema = z.object({
  results: z
    .array(
      z.object({
        taskId: z.uuid(),
        pass: z.boolean(),
        note: z.string().trim().max(300).optional(),
      }),
    )
    .min(1, "Mark at least one task."),
  notes: z.string().trim().max(2000).optional(),
});

/** Score = share of inspected tasks that passed, rounded to a whole percent. */
export function inspectionScore(results: { pass: boolean }[]) {
  return results.length
    ? Math.round((results.filter((r) => r.pass).length / results.length) * 100)
    : 0;
}

export async function recordInspection(
  user: Actor,
  jobId: string,
  raw: z.input<typeof inspectionSchema>,
): Promise<StaffResult<{ inspectionId: string; score: number }>> {
  if (!can(user, "quality.edit") || !z.uuid().safeParse(jobId).success)
    return { ok: false, error: "Only team leads can record inspections." };
  const led = await ledStaff(user.id);
  if (!led) return { ok: false, error: "No staff profile." };
  const job = await db.job.findFirst({
    where: {
      id: jobId,
      deletedAt: null,
      assignments: { some: { staffId: { in: led.staffIds }, publishedAt: { not: null } } },
    },
    select: {
      id: true,
      status: true,
      checklistResults: { select: { id: true, room: true, label: true } },
    },
  });
  if (!job) return { ok: false, error: "That visit isn't one of your team's." };
  if (!["IN_PROGRESS", "COMPLETED", "INVOICED", "PAID"].includes(job.status))
    return { ok: false, error: "Inspect a visit once it has started." };
  const d = inspectionSchema.safeParse(raw);
  if (!d.success)
    return { ok: false, error: d.error.issues[0]?.message ?? "Check the inspection." };
  const results = d.data.results.flatMap((r) => {
    const t = job.checklistResults.find((x) => x.id === r.taskId);
    return t
      ? [{ taskId: t.id, room: t.room, label: t.label, pass: r.pass, note: r.note || null }]
      : [];
  });
  if (!results.length) return { ok: false, error: "Mark at least one task." };
  const score = inspectionScore(results);
  const ins = await db.inspection.create({
    data: { jobId, inspectorId: led.meId, score, results, notes: d.data.notes || null },
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "Inspection",
    entityId: ins.id,
    after: { jobId, score },
  });
  return { ok: true, inspectionId: ins.id, score };
}
