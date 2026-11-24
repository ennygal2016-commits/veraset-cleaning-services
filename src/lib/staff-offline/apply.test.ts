import { describe, expect, it } from "vitest";

import {
  currentAndNext,
  directionsUrl,
  missingPhotos,
  newOpId,
  overlay,
  type AppJob,
  type QueuedOp,
  type StaffToday,
} from "./apply";

const task = (
  id: string,
  room: string,
  extra: Partial<AppJob["tasks"][number]> = {},
): AppJob["tasks"][number] => ({
  id,
  room,
  label: `Task ${id}`,
  status: "PENDING",
  note: null,
  requiresPhoto: false,
  photos: 0,
  assignedStaffId: null,
  updatedAt: "2026-11-15T12:00:00.000Z",
  ...extra,
});

function job(id: string, extra: Partial<AppJob> = {}): AppJob {
  const tasks = extra.tasks ?? [
    task(`${id}-1`, "Kitchen", { requiresPhoto: true }),
    task(`${id}-2`, "Kitchen"),
    task(`${id}-3`, "Bathroom"),
  ];
  return {
    assignmentId: `a-${id}`,
    acknowledged: true,
    isLead: false,
    id,
    number: 1001,
    status: "SCHEDULED",
    windowStart: "2026-11-15T14:00:00.000Z",
    windowEnd: "2026-11-15T16:00:00.000Z",
    minutes: 150,
    service: "Regular cleaning",
    client: "Shah",
    address: "12 Test Ave, Toronto",
    postalCode: "M4M 1A1",
    lat: 43.66,
    lng: -79.33,
    entryMethod: "LOCKBOX",
    hasAccessDetails: true,
    notes: {
      instructions: null,
      office: null,
      pets: null,
      parking: null,
      hazards: null,
      focus: [],
    },
    crew: [{ staffId: "s1", name: "Maria", lead: true }],
    onMyWayAt: null,
    checkedInAt: null,
    checkedIn: false,
    rooms: [
      { room: "Kitchen", total: 2, done: 0 },
      { room: "Bathroom", total: 1, done: 0 },
    ],
    tasks,
    photos: { before: 0, after: 0 },
    ...extra,
  };
}

const snapshot = (jobs: AppJob[]): StaffToday => ({
  generatedAt: "2026-11-15T12:00:00.000Z",
  today: "2026-11-15",
  geofenceRadius: 150,
  me: { staffId: "s1", name: "Maria", isLead: true },
  clock: { onTheClockSince: null, jobId: null },
  stats: { weekMinutes: 600, weekTipsCents: 0 },
  jobs,
  announcements: [],
});

let n = 0;
const op = (
  kind: QueuedOp["kind"],
  jobId: string,
  payload: Record<string, unknown> = {},
  state: QueuedOp["state"] = "pending",
): QueuedOp => ({
  id: `op${++n}`,
  kind,
  jobId,
  at: `2026-11-15T14:0${n % 10}:00.000Z`,
  payload,
  state,
});

describe("overlay (offline optimistic state)", () => {
  it("applies ticks in order and recounts rooms", () => {
    const s = overlay(snapshot([job("j1")]), [
      op("tick", "j1", { taskId: "j1-1", status: "DONE" }),
      op("tick", "j1", { taskId: "j1-2", status: "DONE" }),
      op("tick", "j1", { taskId: "j1-1", status: "PENDING" }),
    ]);
    const j = s.jobs[0]!;
    expect(j.tasks.map((t) => t.status)).toEqual(["PENDING", "DONE", "PENDING"]);
    expect(j.rooms).toEqual([
      { room: "Kitchen", total: 2, done: 1 },
      { room: "Bathroom", total: 1, done: 0 },
    ]);
  });

  it("counts queued photos against before/after and their task", () => {
    const s = overlay(snapshot([job("j1")]), [
      op("photo", "j1", { kind: "BEFORE" }),
      op("photo", "j1", { kind: "AFTER" }),
      op("photo", "j1", { kind: "OTHER", taskId: "j1-1" }),
    ]);
    expect(s.jobs[0]!.photos).toEqual({ before: 1, after: 1 });
    expect(s.jobs[0]!.tasks[0]!.photos).toBe(1);
  });

  it("on my way → en route; check in → on the clock; check out → completed for a solo crew", () => {
    const base = snapshot([job("j1")]);
    const a = overlay(base, [op("onmyway", "j1")]);
    expect(a.jobs[0]!.status).toBe("EN_ROUTE");
    const checkin = op("checkin", "j1");
    const b = overlay(base, [checkin]);
    expect(b.jobs[0]).toMatchObject({ status: "IN_PROGRESS", checkedIn: true });
    expect(b.clock).toEqual({ onTheClockSince: checkin.at, jobId: "j1" });
    const c = overlay(base, [checkin, op("checkout", "j1")]);
    expect(c.jobs[0]).toMatchObject({ status: "COMPLETED", checkedIn: false });
    expect(c.clock.jobId).toBeNull();
  });

  it("keeps a crew job in progress after one member checks out", () => {
    const crew = [
      { staffId: "s1", name: "Maria", lead: true },
      { staffId: "s2", name: "Ana", lead: false },
    ];
    const s = overlay(snapshot([job("j1", { crew })]), [op("checkin", "j1"), op("checkout", "j1")]);
    expect(s.jobs[0]!.status).toBe("IN_PROGRESS");
  });

  it("ignores failed ops and ops for other days' jobs", () => {
    const base = snapshot([job("j1")]);
    const s = overlay(base, [
      op("tick", "j1", { taskId: "j1-1", status: "DONE" }, "failed"),
      op("tick", "gone", { taskId: "x", status: "DONE" }),
    ]);
    expect(s).toEqual(base);
  });
});

describe("missingPhotos", () => {
  it("needs before, after, and one per finished photo-required task", () => {
    const j = job("j1");
    expect(missingPhotos(j)).toEqual(["a before photo", "an after photo"]);
    const done = {
      ...j,
      tasks: j.tasks.map((t) => (t.id === "j1-1" ? { ...t, status: "DONE" as const } : t)),
      photos: { before: 1, after: 2 },
    };
    expect(missingPhotos(done)).toEqual(["a photo for “Task j1-1”"]);
    expect(missingPhotos({ ...done, tasks: done.tasks.map((t) => ({ ...t, photos: 1 })) })).toEqual(
      [],
    );
  });
  it("a skipped photo task doesn't need a photo", () => {
    const j = job("j1", { photos: { before: 1, after: 1 } });
    expect(
      missingPhotos({ ...j, tasks: j.tasks.map((t) => ({ ...t, status: "SKIPPED" as const })) }),
    ).toEqual([]);
  });
});

describe("currentAndNext / directions / op ids", () => {
  it("current = checked in; next = first scheduled or en route that isn't current", () => {
    const s = snapshot([
      job("a", { status: "COMPLETED" }),
      job("b", { status: "IN_PROGRESS", checkedIn: true }),
      job("c"),
      job("d"),
    ]);
    const { current, next } = currentAndNext(s);
    expect(current?.id).toBe("b");
    expect(next?.id).toBe("c");
  });
  it("Apple Maps on iOS, Google elsewhere; falls back to the address", () => {
    expect(directionsUrl(job("a"), true)).toBe(
      "https://maps.apple.com/?daddr=43.66%2C-79.33&dirflg=d",
    );
    expect(
      directionsUrl({ lat: null, lng: null, address: "12 Test Ave", postalCode: "M4M 1A1" }, false),
    ).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=12%20Test%20Ave%20M4M%201A1&travelmode=driving",
    );
  });
  it("op ids are unique and URL-safe", () => {
    const ids = new Set(Array.from({ length: 200 }, newOpId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^[a-f0-9]{32}$/);
  });
});
