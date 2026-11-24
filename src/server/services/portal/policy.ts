/**
 * Cancellation / reschedule / skip policy (Setting "policy.cancellation", default 48 h, 50 %, min $50).
 * Changes are free until `windowHours` before the arrival window; after that a late-change fee of
 * max(feeBps × visit total, minFeeCents), never more than the visit itself. Pure + tested.
 */
import type { JobStatus } from "@prisma/client";

import { pct } from "@/lib/money";

export type CancellationPolicy = { windowHours: number; feeBps: number; minFeeCents: number };
export const DEFAULT_POLICY: CancellationPolicy = {
  windowHours: 48,
  feeBps: 5000,
  minFeeCents: 5000,
};

/** Visits a client may still change themselves. Once the team is on the way, call the office. */
export const CHANGEABLE: readonly JobStatus[] = ["REQUESTED", "CONFIRMED", "SCHEDULED"];

export function parsePolicy(value: unknown): CancellationPolicy {
  const v = (value ?? {}) as Partial<Record<keyof CancellationPolicy, unknown>>;
  const n = (x: unknown, d: number) =>
    typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : d;
  return {
    windowHours: n(v.windowHours, DEFAULT_POLICY.windowHours),
    feeBps: n(v.feeBps, DEFAULT_POLICY.feeBps),
    minFeeCents: n(v.minFeeCents, DEFAULT_POLICY.minFeeCents),
  };
}

export type ChangeQuote = {
  allowed: boolean;
  reason?: "not_changeable" | "started";
  /** Free changes until this instant. */
  freeUntil: Date;
  insideWindow: boolean;
  feeCents: number;
};

export function changeTerms(
  job: { status: JobStatus; windowStart: Date; totalCents: number; billable?: boolean },
  now: Date,
  policy: CancellationPolicy,
): ChangeQuote {
  const freeUntil = new Date(job.windowStart.getTime() - policy.windowHours * 3_600_000);
  const insideWindow = now.getTime() >= freeUntil.getTime();
  if (!CHANGEABLE.includes(job.status))
    return { allowed: false, reason: "not_changeable", freeUntil, insideWindow, feeCents: 0 };
  if (now.getTime() >= job.windowStart.getTime())
    return { allowed: false, reason: "started", freeUntil, insideWindow, feeCents: 0 };
  const fee =
    insideWindow && job.billable !== false
      ? Math.min(job.totalCents, Math.max(pct(job.totalCents, policy.feeBps), policy.minFeeCents))
      : 0;
  return { allowed: true, freeUntil, insideWindow, feeCents: fee };
}
