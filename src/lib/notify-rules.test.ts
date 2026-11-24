import { describe, expect, it } from "vitest";

import { renderTemplate } from "./templates";
import { EVENTS, variablePaths } from "./notify-events";
import {
  clientAllows,
  isSameDay,
  reminderDue,
  smsSendTime,
  torontoAt,
  userAllows,
} from "./notify-rules";

describe("SMS quiet hours (21:00–08:00 Toronto)", () => {
  it("sends now outside quiet hours", () => {
    const noon = torontoAt("2026-11-16", 12 * 60);
    expect(smsSendTime(noon)).toEqual(noon);
  });
  it("holds evening texts until 8:00 the next morning", () => {
    expect(smsSendTime(torontoAt("2026-11-16", 21 * 60 + 5)).toISOString()).toBe(
      torontoAt("2026-11-17", 8 * 60).toISOString(),
    );
    expect(torontoAt("2026-11-17", 8 * 60).toISOString()).toBe("2026-11-17T13:00:00.000Z"); // EST = UTC−5
  });
  it("holds early-morning texts until 8:00 the same day, and honours DST", () => {
    expect(smsSendTime(torontoAt("2026-07-10", 6 * 60)).toISOString()).toBe(
      "2026-07-10T12:00:00.000Z",
    ); // EDT = UTC−4
  });
  it("same-day job updates are exempt", () => {
    const late = torontoAt("2026-11-16", 22 * 60);
    expect(smsSendTime(late, undefined, true)).toEqual(late);
    expect(isSameDay(torontoAt("2026-11-16", 23 * 60 + 30), torontoAt("2026-11-16", 1))).toBe(true);
    expect(isSameDay(torontoAt("2026-11-17", 0), torontoAt("2026-11-16", 23 * 60 + 59))).toBe(
      false,
    );
  });
});

describe("visit reminders", () => {
  const start = new Date("2026-11-20T14:00:00Z");
  const h = (n: number) => new Date(start.getTime() - n * 3_600_000);
  const job = (confirmedHoursBefore: number, status = "SCHEDULED") => ({
    windowStart: start,
    confirmedAt: h(confirmedHoursBefore),
    status,
  });
  it("48 h then 24 h for a booking made a week ahead", () => {
    expect(reminderDue(job(168), h(49))).toBeNull();
    expect(reminderDue(job(168), h(48))).toBe("48h");
    expect(reminderDue(job(168), h(30))).toBe("48h");
    expect(reminderDue(job(168), h(24))).toBe("24h");
    expect(reminderDue(job(168), h(1))).toBe("24h");
    expect(reminderDue(job(168), start)).toBeNull();
  });
  it("only the 24 h reminder for a booking made 30 h ahead; none for 10 h ahead", () => {
    expect(reminderDue(job(30), h(29))).toBeNull();
    expect(reminderDue(job(30), h(20))).toBe("24h");
    expect(reminderDue(job(10), h(5))).toBeNull();
  });
  it("never for cancelled or unconfirmed visits", () => {
    expect(reminderDue(job(168, "CANCELLED"), h(30))).toBeNull();
    expect(
      reminderDue({ windowStart: start, confirmedAt: null, status: "REQUESTED" }, h(30)),
    ).toBeNull();
  });
});

describe("preferences", () => {
  const c = (
    o: Partial<{ notifyEmail: boolean; notifySms: boolean; notificationPrefs: unknown }> = {},
  ) => ({ notifyEmail: true, notifySms: true, notificationPrefs: null, ...o });
  it("respects the global switch and the event group", () => {
    expect(clientAllows(c(), "SMS", "reminders")).toBe(true);
    expect(clientAllows(c({ notifySms: false }), "SMS")).toBe(false);
    expect(
      clientAllows(c({ notificationPrefs: { reminders: { sms: false } } }), "SMS", "reminders"),
    ).toBe(false);
    expect(
      clientAllows(c({ notificationPrefs: { reminders: { sms: false } } }), "EMAIL", "reminders"),
    ).toBe(true);
    expect(userAllows({ "shift.changed": { sms: false } }, "shift.changed", "SMS")).toBe(false);
    expect(userAllows(null, "shift.changed", "PUSH")).toBe(true);
  });
});

describe("event registry", () => {
  it("every default template only uses variables its sample data provides", () => {
    for (const e of EVENTS) {
      const vars = new Set(variablePaths(e.sample));
      for (const [channel, t] of Object.entries(e.channels)) {
        for (const text of [t.subject ?? "", t.body, e.cta?.url ?? ""]) {
          for (const m of text.matchAll(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g))
            expect(vars.has(m[1]!), `${e.key} ${channel}: {{${m[1]}}}`).toBe(true);
        }
        expect(renderTemplate(t.body, e.sample)).not.toMatch(/\{\{/);
      }
    }
  });
  it("keys are unique and SMS bodies fit two segments", () => {
    expect(new Set(EVENTS.map((e) => e.key)).size).toBe(EVENTS.length);
    for (const e of EVENTS)
      if (e.channels.SMS)
        expect(renderTemplate(e.channels.SMS.body, e.sample).length, e.key).toBeLessThanOrEqual(
          306,
        );
  });
});
