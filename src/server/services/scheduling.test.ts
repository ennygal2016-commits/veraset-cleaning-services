import { describe, expect, it } from "vitest";

import {
  autoAssign,
  checkAssignment,
  fsaMinutes,
  rankCandidates,
  straightLineMinutes,
  torontoParts,
  type Place,
  type SlotJob,
  type StaffContext,
} from "./scheduling";

// Wed 18 Nov 2026, Toronto = UTC−5
const at = (hhmm: string, day = "2026-11-18") => new Date(`${day}T${hhmm}:00-05:00`);
const leslieville: Place = { key: "a", lat: 43.6629, lng: -79.3304, fsa: "M4M" };
const danforth: Place = { key: "b", lat: 43.6787, lng: -79.3489, fsa: "M4K" };
const mississauga: Place = { key: "c", lat: 43.589, lng: -79.6441, fsa: "L5B" };

const job = (o: Partial<SlotJob> = {}): SlotJob => ({
  id: "job",
  start: at("09:00"),
  minutes: 180,
  clientId: "client-1",
  place: leslieville,
  zoneId: "east",
  ...o,
});
const staff = (o: Partial<StaffContext> = {}): StaffContext => ({
  id: "maria",
  name: "Maria",
  skills: ["deep-clean"],
  zoneIds: ["east"],
  maxMinutesPerDay: 480,
  maxMinutesPerWeek: 44 * 60,
  availability: [{ dayOfWeek: 3, startMinute: 480, endMinute: 1080 }],
  timeOff: [],
  jobs: [],
  weekMinutes: 0,
  blockedClientIds: [],
  preferredClientIds: [],
  ...o,
});
const opts = {
  travel: (a: Place, b: Place) => straightLineMinutes(a, b) ?? fsaMinutes(a, b),
  bufferMinutes: 15,
};
const types = (c: { type: string }[]) => c.map((x) => x.type);

describe("checkAssignment", () => {
  it("a clean fit has no conflicts", () => {
    expect(checkAssignment(job(), staff(), opts)).toEqual([]);
  });
  it("double-booking is an error", () => {
    const c = checkAssignment(
      job(),
      staff({ jobs: [job({ id: "other", start: at("11:00"), minutes: 120 })] }),
      opts,
    );
    expect(c).toContainEqual(
      expect.objectContaining({ type: "double_booking", severity: "error", withJobId: "other" }),
    );
  });
  it("approved time off is an error, pending time off a warning", () => {
    expect(
      checkAssignment(
        job(),
        staff({ timeOff: [{ start: at("00:00"), end: at("23:59"), approved: true }] }),
        opts,
      )[0],
    ).toMatchObject({ type: "time_off", severity: "error" });
    expect(
      checkAssignment(
        job(),
        staff({ timeOff: [{ start: at("08:00"), end: at("10:00"), approved: false }] }),
        opts,
      )[0],
    ).toMatchObject({ type: "time_off", severity: "warning" });
    expect(
      checkAssignment(
        job(),
        staff({ timeOff: [{ start: at("13:00"), end: at("17:00"), approved: true }] }),
        opts,
      ),
    ).toEqual([]);
  });
  it("outside availability: wrong day or past the end of the shift", () => {
    expect(
      types(checkAssignment(job({ start: at("09:00", "2026-11-19") }), staff(), opts)),
    ).toContain("outside_availability"); // Thursday
    expect(types(checkAssignment(job({ start: at("16:00") }), staff(), opts))).toContain(
      "outside_availability",
    ); // ends 19:00 > 18:00
  });
  it("missing skill and do-not-send are errors", () => {
    expect(
      checkAssignment(job({ requiredSkill: "post-construction" }), staff(), opts)[0],
    ).toMatchObject({ type: "missing_skill", severity: "error" });
    expect(
      checkAssignment(job(), staff({ blockedClientIds: ["client-1"] }), opts)[0],
    ).toMatchObject({ type: "do_not_send", severity: "error" });
  });
  it("travel: too little time between consecutive jobs across the city", () => {
    const before = job({ id: "before", start: at("06:00"), minutes: 165, place: mississauga }); // ends 08:45
    const c = checkAssignment(
      job(),
      staff({
        jobs: [before],
        availability: [{ dayOfWeek: 3, startMinute: 360, endMinute: 1080 }],
      }),
      opts,
    );
    expect(c).toContainEqual(expect.objectContaining({ type: "travel", withJobId: "before" }));
    const near = job({ id: "near", start: at("06:00"), minutes: 150, place: danforth }); // ends 08:30: 30 min = ~15 drive + 15 buffer
    expect(
      types(
        checkAssignment(
          job(),
          staff({
            jobs: [near],
            availability: [{ dayOfWeek: 3, startMinute: 360, endMinute: 1080 }],
          }),
          opts,
        ),
      ),
    ).not.toContain("travel");
  });
  it("travel to the next job is checked too", () => {
    const after = job({ id: "after", start: at("12:15"), minutes: 60, place: mississauga });
    expect(checkAssignment(job(), staff({ jobs: [after] }), opts)).toContainEqual(
      expect.objectContaining({ type: "travel", withJobId: "after" }),
    );
  });
  it("max hours per day and per week (ESA 44 h)", () => {
    const busy = staff({
      jobs: [job({ id: "x", start: at("13:00"), minutes: 330 })],
      availability: [{ dayOfWeek: 3, startMinute: 420, endMinute: 1260 }],
    });
    expect(types(checkAssignment(job(), busy, opts))).toContain("max_daily_hours");
    expect(checkAssignment(job(), staff({ weekMinutes: 42 * 60 }), opts)).toContainEqual(
      expect.objectContaining({ type: "max_weekly_hours", severity: "warning" }),
    );
  });
  it("outside the cleaner's zones is a warning", () => {
    expect(checkAssignment(job({ zoneId: "west" }), staff(), opts)).toEqual([
      expect.objectContaining({ type: "outside_zone", severity: "warning" }),
    ]);
  });
});

describe("ranking and auto-assign", () => {
  const ana = staff({ id: "ana", name: "Ana", preferredClientIds: ["client-1"] });
  const bo = staff({ id: "bo", name: "Bo" });
  const cy = staff({ id: "cy", name: "Cy", blockedClientIds: ["client-1"] });
  it("prefers the client's preferred cleaner; blocked cleaners are ineligible", () => {
    const r = rankCandidates(job(), [bo, cy, ana], opts);
    expect(r.map((c) => c.staffId)).toEqual(["ana", "bo", "cy"]);
    expect(r[0]!.reasons).toContain("Client's preferred cleaner");
    expect(r[2]!.score).toBe(Number.NEGATIVE_INFINITY);
  });
  it("balances workload: the busier cleaner ranks lower", () => {
    const busyBo = staff({
      id: "bo",
      name: "Bo",
      jobs: [job({ id: "x", start: at("13:00"), minutes: 120 })],
    });
    const dee = staff({ id: "dee", name: "Dee" });
    expect(rankCandidates(job(), [busyBo, dee], opts)[0]!.staffId).toBe("dee");
  });
  it("auto-assign fills crews and never double-books across the day's jobs", () => {
    const morning = {
      ...job({ id: "m", start: at("09:00"), minutes: 180 }),
      needed: 2,
      assignedStaffIds: [],
    };
    const overlap = {
      ...job({ id: "o", start: at("10:00"), minutes: 120, clientId: "client-2" }),
      needed: 1,
      assignedStaffIds: [],
    };
    const p = autoAssign([overlap, morning], [ana, bo], opts);
    const m = p.find((x) => x.jobId === "m")!;
    const o = p.find((x) => x.jobId === "o")!;
    expect(m.staffIds.sort()).toEqual(["ana", "bo"]);
    expect(o.staffIds).toEqual([]);
    expect(o.unfilled).toBe(1);
  });
  it("skips cleaners already on the job", () => {
    const p = autoAssign([{ ...job(), needed: 1, assignedStaffIds: ["ana"] }], [ana, bo], opts);
    expect(p[0]!.staffIds).toEqual(["bo"]);
  });
});

describe("travel estimates and time helpers", () => {
  it("straight-line minutes grow with distance; same place is 0", () => {
    expect(straightLineMinutes(leslieville, leslieville)).toBe(0);
    expect(straightLineMinutes(leslieville, danforth)!).toBeLessThan(
      straightLineMinutes(leslieville, mississauga)!,
    );
    expect(straightLineMinutes({ key: "x" }, danforth)).toBeNull();
  });
  it("FSA fallback", () => {
    expect(fsaMinutes({ key: "1", fsa: "M4M" }, { key: "2", fsa: "M4M" })).toBe(10);
    expect(fsaMinutes({ key: "1", fsa: "M4M" }, { key: "2", fsa: "M4K" })).toBe(20);
    expect(fsaMinutes({ key: "1", fsa: "M4M" }, { key: "2", fsa: "M6R" })).toBe(35);
    expect(fsaMinutes({ key: "1", fsa: "M4M" }, { key: "2", fsa: "L5B" })).toBe(50);
  });
  it("Toronto parts across DST", () => {
    expect(torontoParts(new Date("2026-11-18T14:00:00Z"))).toEqual({
      dow: 3,
      minute: 540,
      ymd: "2026-11-18",
    });
    expect(torontoParts(new Date("2026-07-15T13:00:00Z"))).toEqual({
      dow: 3,
      minute: 540,
      ymd: "2026-07-15",
    });
  });
});
