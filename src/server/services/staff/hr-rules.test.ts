import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/db", () => ({ db: {} }));
vi.mock("@/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "http://localhost:3000" } }));

const { documentStatus } = await import("./directory");
const { reminderDue } = await import("./hr");
const { metresBetween } = await import("./time");

const d = (ymd: string | null) => (ymd ? new Date(`${ymd}T00:00:00Z`) : null);

describe("documentStatus", () => {
  const today = "2026-11-15";
  const all = [
    { type: "POLICE_CHECK", expiresOn: d("2027-06-01") },
    { type: "WHMIS", expiresOn: d("2027-03-01") },
    { type: "CONTRACT", expiresOn: null },
  ];
  it("ok when every required document is present and current", () => {
    expect(documentStatus("EMPLOYEE", all, today)).toEqual({ status: "ok", detail: [] });
  });
  it("expiring within 30 days, expired, missing — worst one wins", () => {
    expect(
      documentStatus(
        "EMPLOYEE",
        [...all.slice(1), { type: "POLICE_CHECK", expiresOn: d("2026-12-01") }],
        today,
      ).status,
    ).toBe("expiring");
    expect(documentStatus("EMPLOYEE", all.slice(1), today)).toMatchObject({
      status: "missing",
      detail: ["police check missing"],
    });
    expect(
      documentStatus("EMPLOYEE", [...all, { type: "INSURANCE", expiresOn: d("2026-11-01") }], today)
        .status,
    ).toBe("expired");
  });
  it("contractors need insurance instead of a contract; deleted documents don't count", () => {
    expect(
      documentStatus(
        "CONTRACTOR",
        [
          { type: "POLICE_CHECK", expiresOn: null },
          { type: "INSURANCE", expiresOn: d("2027-01-30"), deletedAt: new Date() },
        ],
        today,
      ).status,
    ).toBe("missing");
  });
});

describe("reminderDue (30 and 7 days, once each)", () => {
  const today = "2026-11-15";
  const doc = (exp: string, r30: Date | null = null, r7: Date | null = null) => ({
    expiresOn: d(exp),
    reminded30At: r30,
    reminded7At: r7,
  });
  it("30-day reminder once, then the 7-day one", () => {
    expect(reminderDue(doc("2026-12-15"), today)).toBe("30");
    expect(reminderDue(doc("2026-12-16"), today)).toBeNull();
    expect(reminderDue(doc("2026-12-10", new Date()), today)).toBeNull();
    expect(reminderDue(doc("2026-11-22", new Date()), today)).toBe("7");
    expect(reminderDue(doc("2026-11-22", new Date(), new Date()), today)).toBeNull();
  });
  it("skips the 30-day one when already inside 7 days; never for expired or undated", () => {
    expect(reminderDue(doc("2026-11-18"), today)).toBe("7");
    expect(reminderDue(doc("2026-11-14"), today)).toBeNull();
    expect(
      reminderDue({ expiresOn: null, reminded30At: null, reminded7At: null }, today),
    ).toBeNull();
  });
});

describe("geofence distance", () => {
  it("metres between two points", () => {
    const home = { lat: 43.6629, lng: -79.3304 };
    expect(metresBetween(home, home)).toBe(0);
    expect(metresBetween(home, { lat: 43.6639, lng: -79.3304 })).toBeGreaterThan(100); // ~111 m north
    expect(metresBetween(home, { lat: 43.6639, lng: -79.3304 })).toBeLessThan(120);
  });
});
