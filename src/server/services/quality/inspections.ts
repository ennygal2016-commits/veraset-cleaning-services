/**
 * Supervisor inspections from the office: a visit's checklist marked pass/fail (score = % passed, or a
 * set 0–100 score), notes and photos. Inspections attach to the job, so every cleaner on the visit
 * gets the score in their performance (staff/profile.ts averages by assignment). Scores below 70
 * alert the quality team.
 */
import "server-only";

import { randomUUID } from "node:crypto";

import { z } from "zod";

import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { putPrivateObject, signedReadUrl } from "@/server/integrations/storage";
import { checkUpload } from "@/server/integrations/uploads";
import { logAudit } from "@/server/services/audit";
import type { FileInput } from "@/server/services/leads";
import { notifyStaff } from "@/server/services/notifications";
import { inspectionScore } from "@/server/services/staff-app/team";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null };
export const LOW_SCORE = 70;
export const MAX_INSPECTION_PHOTOS = 8;

export async function listInspections(days = 90) {
  const rows = await db.inspection.findMany({
    where: { deletedAt: null, inspectedAt: { gte: new Date(Date.now() - days * 86_400_000) } },
    orderBy: { inspectedAt: "desc" },
    take: 200,
    select: {
      id: true,
      score: true,
      inspectedAt: true,
      notes: true,
      inspectorUserId: true,
      inspector: { select: { firstName: true, lastName: true } },
      _count: { select: { photos: true } },
      job: {
        select: {
          id: true,
          number: true,
          client: { select: { displayName: true } },
          assignments: {
            where: { publishedAt: { not: null } },
            select: { staff: { select: { id: true, firstName: true, lastName: true } } },
          },
        },
      },
    },
  });
  const users = await db.user.findMany({
    where: {
      id: { in: rows.map((r) => r.inspectorUserId).filter((x): x is string => Boolean(x)) },
    },
    select: { id: true, name: true },
  });
  const byStaff = new Map<string, { name: string; scores: number[] }>();
  for (const r of rows)
    for (const a of r.job.assignments) {
      const e = byStaff.get(a.staff.id) ?? {
        name: `${a.staff.firstName} ${a.staff.lastName}`,
        scores: [],
      };
      e.scores.push(r.score);
      byStaff.set(a.staff.id, e);
    }
  return {
    rows: rows.map((r) => ({
      ...r,
      by: r.inspector
        ? `${r.inspector.firstName} ${r.inspector.lastName}`
        : (users.find((u) => u.id === r.inspectorUserId)?.name ?? "Office"),
    })),
    staffAverages: [...byStaff.entries()]
      .map(([id, v]) => ({
        id,
        name: v.name,
        count: v.scores.length,
        avg: Math.round(v.scores.reduce((a, b) => a + b, 0) / v.scores.length),
      }))
      .sort((a, b) => a.avg - b.avg),
  };
}

/** Visits that can be inspected (started in the last 14 days) with their checklist. */
export async function inspectableJobs() {
  return db.job.findMany({
    where: {
      deletedAt: null,
      status: { in: ["IN_PROGRESS", "COMPLETED", "INVOICED", "PAID"] },
      windowStart: { gte: new Date(Date.now() - 14 * 86_400_000) },
    },
    orderBy: { windowStart: "desc" },
    take: 60,
    select: {
      id: true,
      number: true,
      windowStart: true,
      client: { select: { displayName: true } },
      assignments: {
        where: { publishedAt: { not: null } },
        select: { staff: { select: { firstName: true } } },
      },
      checklistResults: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, room: true, label: true, status: true },
      },
    },
  });
}

export const inspectionSchema = z.object({
  jobId: z.uuid({ message: "Choose a visit" }),
  results: z
    .array(
      z.object({
        taskId: z.uuid(),
        pass: z.boolean(),
        note: z.string().trim().max(300).optional(),
      }),
    )
    .max(300)
    .default([]),
  /** Overall score when tasks aren't marked (0–100) */
  score: z.coerce.number().int().min(0).max(100).optional(),
  notes: z.string().trim().max(2000).optional(),
});

export async function createInspection(
  user: Actor,
  raw: z.input<typeof inspectionSchema>,
  files: FileInput[],
  ctx: Ctx = {},
): Promise<{ ok: true; id: string; score: number } | { ok: false; error: string }> {
  if (!can(user, "quality.edit"))
    return { ok: false, error: "You don't have permission to record inspections." };
  const p = inspectionSchema.safeParse(raw);
  if (!p.success)
    return { ok: false, error: p.error.issues[0]?.message ?? "Check the inspection." };
  if (files.length > MAX_INSPECTION_PHOTOS)
    return { ok: false, error: `Up to ${MAX_INSPECTION_PHOTOS} photos.` };
  const job = await db.job.findFirst({
    where: { id: p.data.jobId, deletedAt: null },
    select: {
      id: true,
      number: true,
      status: true,
      checklistResults: { select: { id: true, room: true, label: true } },
    },
  });
  if (!job) return { ok: false, error: "Visit not found." };
  if (!["IN_PROGRESS", "COMPLETED", "INVOICED", "PAID"].includes(job.status))
    return { ok: false, error: "Inspect a visit once it has started." };
  const results = p.data.results.flatMap((r) => {
    const t = job.checklistResults.find((x) => x.id === r.taskId);
    return t
      ? [{ taskId: t.id, room: t.room, label: t.label, pass: r.pass, note: r.note || null }]
      : [];
  });
  if (!results.length && p.data.score === undefined)
    return { ok: false, error: "Mark the tasks or give an overall score." };
  const score = p.data.score ?? inspectionScore(results);
  const checked = [];
  for (const f of files) {
    const c = checkUpload("photo", f);
    if (!c.ok) return { ok: false, error: `${f.name}: ${c.error}` };
    checked.push({ f, c });
  }
  const staff = await db.staff.findFirst({ where: { userId: user.id }, select: { id: true } });
  const keys = [];
  for (const { f, c } of checked) {
    const key = `jobs/${job.id}/photos/${randomUUID()}.${c.ext}`;
    await putPrivateObject(key, f.bytes, c.contentType);
    keys.push(key);
  }
  const ins = await db.inspection.create({
    data: {
      jobId: job.id,
      inspectorId: staff?.id ?? null,
      inspectorUserId: user.id,
      score,
      results,
      notes: p.data.notes || null,
      photos: {
        create: keys.map((storageKey) => ({
          jobId: job.id,
          kind: "INSPECTION" as const,
          storageKey,
          uploadedById: user.id,
        })),
      },
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "Inspection",
    entityId: ins.id,
    after: { jobId: job.id, score, tasks: results.length, photos: keys.length },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  if (score < LOW_SCORE)
    await notifyStaff({
      permission: "quality.edit",
      title: `Low inspection score on J-${job.number}: ${score}`,
      body:
        p.data.notes?.slice(0, 160) ?? `${results.filter((r) => !r.pass).length} task(s) failed`,
      entity: { type: "Job", id: job.id },
    });
  return { ok: true, id: ins.id, score };
}

export async function inspectionDetail(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const i = await db.inspection.findFirst({
    where: { id, deletedAt: null },
    include: {
      photos: { where: { deletedAt: null } },
      job: { select: { id: true, number: true, client: { select: { displayName: true } } } },
    },
  });
  if (!i) return null;
  return {
    ...i,
    photoUrls: await Promise.all(
      i.photos.map(async (ph) => ({ id: ph.id, url: await signedReadUrl(ph.storageKey, 600) })),
    ),
    results: (i.results ?? []) as {
      room: string;
      label: string;
      pass: boolean;
      note: string | null;
    }[],
  };
}
