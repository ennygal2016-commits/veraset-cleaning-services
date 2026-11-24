/**
 * Offline sync for the staff app. The device queues ops (IndexedDB) while offline and posts them
 * in order when back online. Each op id is claimed once in SyncOp: a replayed op returns the
 * stored result instead of applying again. Business refusals (e.g. outside the geofence without
 * a reason) are stored too, so the device can show them; unexpected errors release the claim so
 * the op is retried. Conflicts resolve last-write-wins in server arrival order.
 */
import "server-only";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { db } from "@/server/db";
import { checkIn, checkOut } from "@/server/services/staff/time";

import { onMyWay, reportIssue, tickTask } from "./field";
import { registerPhoto } from "./photos";

const gps = z.object({ lat: z.number(), lng: z.number() }).nullish();
const opSchema = z.object({
  id: z
    .string()
    .min(8)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/),
  kind: z.enum(["tick", "photo", "checkin", "checkout", "onmyway", "issue"]),
  jobId: z.uuid(),
  at: z.string().max(40).nullish(),
  payload: z.record(z.string(), z.unknown()).default({}),
});
export const syncBodySchema = z.object({ ops: z.array(z.unknown()).max(100) });
export type SyncOpInput = z.infer<typeof opSchema>;
export type SyncResult = {
  id: string;
  ok: boolean;
  error?: string;
  data?: Record<string, unknown>;
  retry?: boolean;
};

async function apply(
  userId: string,
  op: SyncOpInput,
): Promise<{ ok: boolean; error?: string } & Record<string, unknown>> {
  const p = op.payload;
  const g = gps.safeParse(p.gps);
  const position = g.success ? (g.data ?? null) : null;
  switch (op.kind) {
    case "tick":
      return tickTask(userId, op.jobId, p);
    case "photo":
      return registerPhoto(userId, op.jobId, op.id, p);
    case "checkin":
      return checkIn(userId, op.jobId, position, {
        at: op.at,
        reason: typeof p.reason === "string" ? p.reason : null,
      });
    case "checkout":
      return checkOut(userId, op.jobId, position, {
        at: op.at,
        photoSkipReason: typeof p.photoSkipReason === "string" ? p.photoSkipReason : null,
        breakMinutes: Number(p.breakMinutes) || 0,
        mileageKm: Number(p.mileageKm) || 0,
        travelMinutes: Number(p.travelMinutes) || 0,
      });
    case "onmyway":
      return onMyWay(userId, op.jobId, { etaMinutes: p.etaMinutes, at: op.at });
    case "issue":
      return reportIssue(userId, op.jobId, p);
  }
}

export async function applyOne(userId: string, raw: unknown): Promise<SyncResult> {
  const parsed = opSchema.safeParse(raw);
  const id =
    typeof (raw as { id?: unknown })?.id === "string"
      ? String((raw as { id: string }).id).slice(0, 64)
      : "?";
  if (!parsed.success) return { id, ok: false, error: "Invalid change." };
  const op = parsed.data;
  try {
    await db.syncOp.create({ data: { id: op.id, userId, kind: op.kind } });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    const prior = await db.syncOp.findUnique({ where: { id: op.id } });
    if (!prior || prior.userId !== userId)
      return { id: op.id, ok: false, error: "Invalid change." };
    if (prior.result == null) return { id: op.id, ok: false, error: "Still syncing.", retry: true };
    return { id: op.id, ...(prior.result as { ok: boolean; error?: string }) };
  }
  try {
    const { ok, error, ...data } = await apply(userId, op);
    const result = ok
      ? { ok: true, data }
      : { ok: false, error: error ?? "Couldn't apply this change." };
    await db.syncOp.update({
      where: { id: op.id },
      data: { result: result as Prisma.InputJsonValue },
    });
    return { id: op.id, ...result };
  } catch (err) {
    await db.syncOp.delete({ where: { id: op.id } }).catch(() => undefined);
    console.error("[staff-sync] op failed", op.kind, err);
    return { id: op.id, ok: false, error: "Server error — will retry.", retry: true };
  }
}

/** Apply a batch in order (the device's order is the order things happened). */
export async function applyBatch(userId: string, ops: unknown[]) {
  const results: SyncResult[] = [];
  for (const op of ops) results.push(await applyOne(userId, op));
  return results;
}
