/**
 * Staff app offline model (pure). Queued ops are overlaid on the last server snapshot so the UI
 * shows ticks, photos and check-in/out immediately — online or not. The server stays the source
 * of truth: after a sync the fresh snapshot replaces the overlay.
 */
import type { AppJob, StaffToday } from "@/server/services/staff-app/today";

export type OpKind = "tick" | "photo" | "checkin" | "checkout" | "onmyway" | "issue";
export type TaskStatus = "PENDING" | "DONE" | "SKIPPED" | "NOT_APPLICABLE";
export type PhotoKind = "BEFORE" | "AFTER" | "ISSUE" | "DAMAGE" | "OTHER";

export type QueuedOp = {
  seq?: number;
  id: string;
  kind: OpKind;
  jobId: string;
  /** Device time the action happened (ISO). */
  at: string;
  payload: Record<string, unknown>;
  state: "pending" | "failed";
  error?: string;
};

export type { AppJob, StaffToday };

/** Random op id (URL-safe, 22+ chars). */
export function newOpId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Required photos still missing: a before, an after, and one per photo-required task that's done. */
export function missingPhotos(job: Pick<AppJob, "tasks" | "photos">) {
  const out: string[] = [];
  if (!job.photos.before) out.push("a before photo");
  if (!job.photos.after) out.push("an after photo");
  for (const t of job.tasks)
    if (t.requiresPhoto && t.status === "DONE" && !t.photos) out.push(`a photo for “${t.label}”`);
  return out;
}

function recountRooms(job: AppJob): AppJob {
  return {
    ...job,
    rooms: job.rooms.map((r) => ({
      ...r,
      done: job.tasks.filter((t) => t.room === r.room && t.status !== "PENDING").length,
    })),
  };
}

function applyToJob(job: AppJob, op: QueuedOp, crewSize: number): AppJob {
  const p = op.payload;
  switch (op.kind) {
    case "tick": {
      const tasks = job.tasks.map((t) =>
        t.id === p.taskId
          ? {
              ...t,
              status: p.status as TaskStatus,
              ...(typeof p.note === "string" ? { note: p.note } : {}),
            }
          : t,
      );
      return recountRooms({ ...job, tasks });
    }
    case "photo": {
      if (p.taskId)
        return {
          ...job,
          tasks: job.tasks.map((t) => (t.id === p.taskId ? { ...t, photos: t.photos + 1 } : t)),
        };
      if (p.kind === "BEFORE")
        return { ...job, photos: { ...job.photos, before: job.photos.before + 1 } };
      if (p.kind === "AFTER")
        return { ...job, photos: { ...job.photos, after: job.photos.after + 1 } };
      return job;
    }
    case "onmyway":
      return job.status === "SCHEDULED" ? { ...job, status: "EN_ROUTE", onMyWayAt: op.at } : job;
    case "checkin":
      return {
        ...job,
        status: "IN_PROGRESS",
        checkedIn: true,
        checkedInAt: job.checkedInAt ?? op.at,
      };
    case "checkout":
      return { ...job, checkedIn: false, status: crewSize <= 1 ? "COMPLETED" : job.status };
    default:
      return job;
  }
}

/** Snapshot + pending ops (in order) → what the cleaner should see now. */
export function overlay(snapshot: StaffToday, ops: QueuedOp[]): StaffToday {
  let out = snapshot;
  for (const op of ops) {
    if (op.state !== "pending") continue;
    const job = out.jobs.find((j) => j.id === op.jobId);
    if (!job) continue;
    const next = applyToJob(job, op, job.crew.length);
    let clock = out.clock;
    if (op.kind === "checkin") clock = { onTheClockSince: op.at, jobId: op.jobId };
    if (op.kind === "checkout" && clock.jobId === op.jobId)
      clock = { onTheClockSince: null, jobId: null };
    out = { ...out, clock, jobs: out.jobs.map((j) => (j.id === op.jobId ? next : j)) };
  }
  return out;
}

/** The visit to show as "current" (checked in) and the next one to head to. */
export function currentAndNext(today: StaffToday) {
  const current = today.jobs.find((j) => j.checkedIn) ?? null;
  const next =
    today.jobs.find((j) => j !== current && ["SCHEDULED", "EN_ROUTE"].includes(j.status)) ?? null;
  return { current, next };
}

/** Directions deep link: Apple Maps on iOS, Google Maps elsewhere. */
export function directionsUrl(
  job: Pick<AppJob, "lat" | "lng" | "address" | "postalCode">,
  ios: boolean,
) {
  const dest =
    job.lat != null && job.lng != null
      ? `${job.lat},${job.lng}`
      : `${job.address} ${job.postalCode}`;
  return ios
    ? `https://maps.apple.com/?daddr=${encodeURIComponent(dest)}&dirflg=d`
    : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&travelmode=driving`;
}
