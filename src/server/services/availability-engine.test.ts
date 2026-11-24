import { describe, expect, it } from "vitest";

import { computeSlots, type SlotParams, type StaffDay } from "./availability-engine";
import { torontoMinuteToUtc } from "./pricing-time";

const DAY = "2026-11-18"; // Wednesday, EST (UTC−5)
const at = (hhmm: string, ymd = DAY) => {
  const [h, m] = hhmm.split(":").map(Number);
  return torontoMinuteToUtc(ymd, h! * 60 + m!).getTime();
};
const iv = (from: string, to: string, ymd = DAY) => ({ start: at(from, ymd), end: at(to, ymd) });
const staff = (id: string, over: Partial<StaffDay> = {}): StaffDay => ({
  id,
  available: [iv("08:00", "17:00")],
  timeOff: [],
  busy: [],
  bookedMinutes: 0,
  ...over,
});

const params = (over: Partial<SlotParams> = {}): SlotParams => ({
  ymd: DAY,
  hours: { open: 8 * 60, close: 17 * 60 },
  windowMinutes: 120,
  stepMinutes: 60,
  durationMinutes: 120,
  teamSize: 2,
  bufferMinutes: 30,
  maxDailyMinutes: 8 * 60,
  leadTimeMinutes: 24 * 60,
  now: new Date("2026-11-10T15:00:00Z"),
  staff: [staff("a"), staff("b")],
  unassigned: [],
  zoneLoad: [],
  zoneCapacity: null,
  ...over,
});
const starts = (p: Partial<SlotParams>) =>
  computeSlots(params(p)).map((s) => s.label.split("–")[0]);

describe("computeSlots", () => {
  it("offers 2-hour windows every hour that end the job by closing", () => {
    const slots = computeSlots(params());
    expect(slots.map((s) => s.label)).toEqual([
      "8:00–10:00 am",
      "9:00–11:00 am",
      "10:00 am–12:00 pm",
      "11:00 am–1:00 pm",
      "12:00–2:00 pm",
      "1:00–3:00 pm",
      "2:00–4:00 pm",
      "3:00–5:00 pm",
    ]);
    expect(slots[0]!.start.toISOString()).toBe("2026-11-18T13:00:00.000Z");
    expect(slots[0]!.end.getTime() - slots[0]!.start.getTime()).toBe(120 * 60_000);
  });
  it("longer jobs shorten the day", () =>
    expect(starts({ durationMinutes: 300 })).toEqual([
      "8:00",
      "9:00",
      "10:00 am",
      "11:00 am",
      "12:00",
    ]));
  it("closed days and missing staff give nothing", () => {
    expect(computeSlots(params({ hours: null }))).toEqual([]);
    expect(computeSlots(params({ staff: [staff("a")] }))).toEqual([]);
    expect(computeSlots(params({ staff: [] }))).toEqual([]);
  });
  it("a single cleaner job only needs one free cleaner", () => {
    expect(computeSlots(params({ teamSize: 1, staff: [staff("a")] }))).toHaveLength(8);
  });

  describe("existing assignments + travel buffer", () => {
    const busyA = [staff("a", { busy: [iv("10:00", "12:00")], bookedMinutes: 120 }), staff("b")];
    it("blocks windows within 30 min of another job for a full team", () => {
      // job [s, s+2h] padded by 30 min must clear 10:00–12:00 → s ≥ 12:30 or s+2:30 ≤ 10:00 (s ≤ 7:30)
      expect(starts({ staff: busyA })).toEqual(["1:00", "2:00", "3:00"]);
    });
    it("half-hour steps show the buffer edge exactly", () => {
      expect(starts({ staff: busyA, stepMinutes: 30 })[0]).toBe("12:30");
    });
    it("custom buffer: back-to-back allowed with none", () =>
      expect(starts({ staff: busyA, stepMinutes: 30, bufferMinutes: 0 }).slice(0, 2)).toEqual([
        "8:00",
        "12:00",
      ]));
    it("the other cleaner can still take one-person jobs", () =>
      expect(computeSlots(params({ staff: busyA, teamSize: 1 }))).toHaveLength(8));
  });

  it("approved time off removes a cleaner for overlapping windows", () => {
    const s = [staff("a"), staff("b", { timeOff: [iv("13:00", "17:00")] })];
    expect(starts({ staff: s })).toEqual(["8:00", "9:00", "10:00 am", "11:00 am"]);
  });
  it("time off spanning days (UTC instants) still applies", () => {
    const s = [
      staff("a"),
      staff("b", {
        timeOff: [{ start: at("00:00", "2026-11-17"), end: at("00:00", "2026-11-20") }],
      }),
    ];
    expect(computeSlots(params({ staff: s }))).toEqual([]);
  });
  it("respects each cleaner's availability blocks", () => {
    const s = [staff("a"), staff("b", { available: [iv("12:00", "17:00")] })];
    expect(starts({ staff: s })).toEqual(["12:00", "1:00", "2:00", "3:00"]);
    const split = [
      staff("a"),
      staff("b", { available: [iv("08:00", "11:00"), iv("13:00", "17:00")] }),
    ];
    expect(starts({ staff: split })).toEqual(["8:00", "9:00", "1:00", "2:00", "3:00"]);
  });
  it("max daily hours", () => {
    const tired = [staff("a", { bookedMinutes: 7 * 60 }), staff("b")];
    expect(computeSlots(params({ staff: tired }))).toEqual([]);
    const ok = [staff("a", { bookedMinutes: 6 * 60 }), staff("b")];
    expect(computeSlots(params({ staff: ok }))).toHaveLength(8);
  });
  it("lead time hides windows too soon", () => {
    const now = new Date(at("10:30", "2026-11-17"));
    expect(starts({ now })).toEqual(["11:00 am", "12:00", "1:00", "2:00", "3:00"]);
    const tue = "2026-11-17";
    const s = [
      staff("a", { available: [iv("08:00", "17:00", tue)] }),
      staff("b", { available: [iv("08:00", "17:00", tue)] }),
    ];
    expect(starts({ now, leadTimeMinutes: 0, ymd: tue, staff: s }).at(0)).toBe("11:00 am");
  });
  it("unassigned bookings consume cleaners from the pool", () => {
    const s = [staff("a"), staff("b"), staff("c")];
    const unassigned = [{ ...iv("09:00", "11:00"), cleaners: 2 }];
    // windows overlapping 08:30–11:30 (padded) have only 1 spare cleaner
    expect(starts({ staff: s, unassigned })).toEqual(["12:00", "1:00", "2:00", "3:00"]);
    expect(computeSlots(params({ staff: s, unassigned }))[0]!.spareCleaners).toBe(3);
  });
  it("zone capacity caps concurrent cleaners", () => {
    const s = [staff("a"), staff("b"), staff("c"), staff("d")];
    const zoneLoad = [{ ...iv("08:00", "12:00"), cleaners: 2 }];
    expect(starts({ staff: s, zoneLoad, zoneCapacity: 3 })).toEqual([
      "12:00",
      "1:00",
      "2:00",
      "3:00",
    ]);
    expect(computeSlots(params({ staff: s, zoneLoad, zoneCapacity: 4 }))).toHaveLength(8);
  });
  it("DST end day (1 Nov 2026) keeps local 8:00 arrivals", () => {
    const ymd = "2026-11-01";
    const slots = computeSlots(
      params({
        ymd,
        staff: [
          staff("a", { available: [iv("08:00", "17:00", ymd)] }),
          staff("b", { available: [iv("08:00", "17:00", ymd)] }),
        ],
        now: new Date("2026-10-20T12:00:00Z"),
      }),
    );
    expect(slots[0]!.start.toISOString()).toBe("2026-11-01T13:00:00.000Z");
    expect(slots[0]!.label).toBe("8:00–10:00 am");
  });
});
