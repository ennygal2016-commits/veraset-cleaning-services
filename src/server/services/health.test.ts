import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { server } from "@/test/msw/server";

import { getHealthReport } from "./health";

const now = () => new Date("2026-11-11T12:00:00Z");

describe("getHealthReport", () => {
  it("is ok when every check passes", async () => {
    const report = await getHealthReport({ db: async () => 1, redis: async () => "PONG" }, { now });
    expect(report.status).toBe("ok");
    expect(report.checks.db?.status).toBe("ok");
    expect(report.checks.redis?.status).toBe("ok");
    expect(report.timestamp).toBe("2026-11-11T12:00:00.000Z");
  });

  it("is error when any check throws, and keeps the message", async () => {
    const report = await getHealthReport({
      db: async () => 1,
      redis: async () => {
        throw new Error("ECONNREFUSED");
      },
    });
    expect(report.status).toBe("error");
    expect(report.checks.db?.status).toBe("ok");
    expect(report.checks.redis).toMatchObject({ status: "error", error: "ECONNREFUSED" });
  });

  it("fails a check that exceeds the timeout", async () => {
    const report = await getHealthReport(
      { db: () => new Promise((resolve) => setTimeout(resolve, 200)) },
      { timeoutMs: 20 },
    );
    expect(report.checks.db).toMatchObject({ status: "error", error: "Timed out after 20ms" });
  });

  it("works with external HTTP dependencies mocked by MSW", async () => {
    server.use(http.get("https://status.example.test/ping", () => HttpResponse.json({ ok: true })));
    const report = await getHealthReport({
      upstream: async () => {
        const res = await fetch("https://status.example.test/ping");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      },
    });
    expect(report.status).toBe("ok");
  });
});
