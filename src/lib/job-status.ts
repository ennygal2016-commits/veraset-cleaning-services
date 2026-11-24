/**
 * Job lifecycle (pure; safe in client components). The only allowed moves:
 *
 *   REQUESTED → CONFIRMED → SCHEDULED → EN_ROUTE → IN_PROGRESS → COMPLETED → INVOICED → PAID
 *   any open state → CANCELLED · SCHEDULED/EN_ROUTE → NO_ACCESS
 *
 * Plus the practical back-steps the office needs: SCHEDULED → CONFIRMED (all cleaners removed),
 * EN_ROUTE → SCHEDULED (started by mistake), SCHEDULED → IN_PROGRESS (checked in without "on my
 * way"), CANCELLED → CONFIRMED (reinstated, reason required) and INVOICED → COMPLETED (invoice voided).
 */
export const JOB_STATUSES = [
  "DRAFT",
  "REQUESTED",
  "CONFIRMED",
  "SCHEDULED",
  "EN_ROUTE",
  "IN_PROGRESS",
  "COMPLETED",
  "INVOICED",
  "PAID",
  "CANCELLED",
  "NO_ACCESS",
] as const;
export type JobStatusValue = (typeof JOB_STATUSES)[number];

export const TRANSITIONS: Record<JobStatusValue, readonly JobStatusValue[]> = {
  DRAFT: ["REQUESTED", "CONFIRMED", "CANCELLED"],
  REQUESTED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["SCHEDULED", "CANCELLED"],
  SCHEDULED: ["EN_ROUTE", "IN_PROGRESS", "CONFIRMED", "CANCELLED", "NO_ACCESS"],
  EN_ROUTE: ["IN_PROGRESS", "SCHEDULED", "NO_ACCESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: ["INVOICED"],
  INVOICED: ["PAID", "COMPLETED"],
  PAID: [],
  CANCELLED: ["CONFIRMED"],
  NO_ACCESS: [],
};

/** Moves that must carry a reason (cancellations, no-access, reinstating, stepping back). */
const NEEDS_REASON = new Set([
  "CANCELLED",
  "NO_ACCESS",
  "CANCELLED>CONFIRMED",
  "SCHEDULED>CONFIRMED",
  "EN_ROUTE>SCHEDULED",
  "INVOICED>COMPLETED",
]);

export type TransitionCheck = { ok: true } | { ok: false; error: string };

export function checkTransition(from: string, to: string, reason?: string | null): TransitionCheck {
  if (!(JOB_STATUSES as readonly string[]).includes(to))
    return { ok: false, error: `Unknown status ${to}.` };
  if (from === to) return { ok: false, error: `The job is already ${label(to).toLowerCase()}.` };
  const allowed = TRANSITIONS[from as JobStatusValue] ?? [];
  if (!allowed.includes(to as JobStatusValue))
    return {
      ok: false,
      error: `A ${label(from).toLowerCase()} job can't move to ${label(to).toLowerCase()}.`,
    };
  if ((NEEDS_REASON.has(to) || NEEDS_REASON.has(`${from}>${to}`)) && !reason?.trim())
    return { ok: false, error: `Give a reason for moving the job to ${label(to).toLowerCase()}.` };
  return { ok: true };
}

/** Timestamp column set when a job enters a status. */
export const STATUS_TIMESTAMP: Partial<
  Record<
    JobStatusValue,
    "confirmedAt" | "enRouteAt" | "checkedInAt" | "completedAt" | "cancelledAt"
  >
> = {
  CONFIRMED: "confirmedAt",
  EN_ROUTE: "enRouteAt",
  IN_PROGRESS: "checkedInAt",
  COMPLETED: "completedAt",
  CANCELLED: "cancelledAt",
};

/** Statuses the dispatch board can still move or reassign. */
export const SCHEDULABLE: readonly JobStatusValue[] = ["REQUESTED", "CONFIRMED", "SCHEDULED"];
/** Statuses that occupy a cleaner's time. */
export const OCCUPYING: readonly JobStatusValue[] = [
  "REQUESTED",
  "CONFIRMED",
  "SCHEDULED",
  "EN_ROUTE",
  "IN_PROGRESS",
  "COMPLETED",
];

const LABELS: Record<string, string> = {
  DRAFT: "Draft",
  REQUESTED: "Requested",
  CONFIRMED: "Confirmed",
  SCHEDULED: "Scheduled",
  EN_ROUTE: "En route",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  INVOICED: "Invoiced",
  PAID: "Paid",
  CANCELLED: "Cancelled",
  NO_ACCESS: "No access",
};
export const label = (s: string) => LABELS[s] ?? s;
