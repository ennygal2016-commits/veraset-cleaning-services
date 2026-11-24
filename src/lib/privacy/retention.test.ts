import { describe, expect, it } from "vitest";

import { photoHeldByIncident, retentionCutoffs } from "./retention";

describe("retention cut-offs", () => {
  const now = new Date("2026-11-18T08:00:00Z");
  it("months, days and years back from now; 0 keeps forever", () => {
    const c = retentionCutoffs(
      {
        jobPhotosMonths: 12,
        messageLogMonths: 24,
        webhookPayloadDays: 90,
        abandonedLeadMonths: 0,
        chatTranscriptMonths: 1,
        auditLogYears: 7,
      },
      now,
    );
    expect(c.jobPhotosMonths?.toISOString()).toBe("2025-11-18T08:00:00.000Z");
    expect(c.messageLogMonths?.toISOString()).toBe("2024-11-18T08:00:00.000Z");
    expect(c.webhookPayloadDays?.toISOString()).toBe("2026-08-20T08:00:00.000Z");
    expect(c.abandonedLeadMonths).toBeNull();
    expect(c.auditLogYears?.toISOString()).toBe("2019-11-18T08:00:00.000Z");
  });
  it("month arithmetic clamps to the end of shorter months", () => {
    const c = retentionCutoffs(
      {
        jobPhotosMonths: 1,
        messageLogMonths: 0,
        webhookPayloadDays: 0,
        abandonedLeadMonths: 0,
        chatTranscriptMonths: 0,
        auditLogYears: 0,
      },
      new Date("2026-03-31T12:00:00Z"),
    );
    expect(c.jobPhotosMonths?.toISOString()).toBe("2026-02-28T12:00:00.000Z");
  });
  it("incident photos are held while the incident or claim is live", () => {
    expect(photoHeldByIncident(null)).toBe(false);
    expect(photoHeldByIncident({ status: "OPEN", claimStatus: "NOT_FILED" })).toBe(true);
    expect(photoHeldByIncident({ status: "RESOLVED", claimStatus: "FILED" })).toBe(true);
    expect(photoHeldByIncident({ status: "RESOLVED", claimStatus: "PAID" })).toBe(false);
  });
});
