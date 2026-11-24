/**
 * Data-retention cut-offs (pure, tested). Each category keeps rows newer than its cut-off; 0 in the
 * policy means "keep forever" (null cut-off). Months and years are calendar-based in UTC.
 */
export type RetentionPolicy = {
  jobPhotosMonths: number;
  messageLogMonths: number;
  webhookPayloadDays: number;
  abandonedLeadMonths: number;
  chatTranscriptMonths: number;
  auditLogYears: number;
};

export type Cutoffs = { [K in keyof RetentionPolicy]: Date | null };

const minusMonths = (d: Date, n: number) => {
  const x = new Date(d);
  const day = x.getUTCDate();
  x.setUTCDate(1);
  x.setUTCMonth(x.getUTCMonth() - n);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, last));
  return x;
};

export function retentionCutoffs(p: RetentionPolicy, now: Date): Cutoffs {
  const months = (n: number) => (n > 0 ? minusMonths(now, n) : null);
  return {
    jobPhotosMonths: months(p.jobPhotosMonths),
    messageLogMonths: months(p.messageLogMonths),
    webhookPayloadDays:
      p.webhookPayloadDays > 0 ? new Date(now.getTime() - p.webhookPayloadDays * 86_400_000) : null,
    abandonedLeadMonths: months(p.abandonedLeadMonths),
    chatTranscriptMonths: months(p.chatTranscriptMonths),
    auditLogYears: p.auditLogYears > 0 ? minusMonths(now, p.auditLogYears * 12) : null,
  };
}

/** Photos tied to an incident stay while the incident or insurance claim is still live. */
export function photoHeldByIncident(
  incident: { status: string; claimStatus: string } | null,
): boolean {
  if (!incident) return false;
  return (
    !["RESOLVED", "CLOSED"].includes(incident.status) ||
    ["FILED", "APPROVED"].includes(incident.claimStatus)
  );
}

export const REMOVED = "[removed after retention period]";
