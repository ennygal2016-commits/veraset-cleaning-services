/**
 * Status → tone mapping for StatusChip. Tones follow CLAUDE.md:
 * Scheduled = blue, En route = sun, In progress = green, Completed = grey,
 * Issue / Late = coral, Draft = sun-tint.
 */
export type StatusTone = "blue" | "sun" | "green" | "grey" | "coral" | "draft";

export const JOB_STATUSES = {
  requested: { label: "Requested", tone: "draft" },
  confirmed: { label: "Confirmed", tone: "blue" },
  scheduled: { label: "Scheduled", tone: "blue" },
  en_route: { label: "En route", tone: "sun" },
  in_progress: { label: "In progress", tone: "green" },
  completed: { label: "Completed", tone: "grey" },
  invoiced: { label: "Invoiced", tone: "grey" },
  paid: { label: "Paid", tone: "green" },
  cancelled: { label: "Cancelled", tone: "grey" },
  no_access: { label: "No access", tone: "coral" },
  issue: { label: "Issue", tone: "coral" },
  late: { label: "Late", tone: "coral" },
  draft: { label: "Draft", tone: "draft" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export const INVOICE_STATUSES = {
  draft: { label: "Draft", tone: "draft" },
  sent: { label: "Sent", tone: "blue" },
  partial: { label: "Partially paid", tone: "sun" },
  paid: { label: "Paid", tone: "green" },
  overdue: { label: "Overdue", tone: "coral" },
  void: { label: "Void", tone: "grey" },
  refunded: { label: "Refunded", tone: "grey" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export const TICKET_STATUSES = {
  open: { label: "Open", tone: "blue" },
  pending: { label: "Waiting on client", tone: "sun" },
  in_progress: { label: "In progress", tone: "green" },
  breached: { label: "SLA breached", tone: "coral" },
  resolved: { label: "Resolved", tone: "grey" },
  closed: { label: "Closed", tone: "grey" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export const LEAD_STATUSES = {
  new: { label: "New", tone: "blue" },
  contacted: { label: "Contacted", tone: "sun" },
  walkthrough: { label: "Walkthrough booked", tone: "sun" },
  quote_sent: { label: "Quote sent", tone: "draft" },
  won: { label: "Won", tone: "green" },
  lost: { label: "Lost", tone: "grey" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

/** Website content, reviews, referrals, campaigns and gift cards (Marketing, Phase 18). */
export const CONTENT_STATUSES = {
  draft: { label: "Draft", tone: "draft" },
  scheduled: { label: "Scheduled", tone: "blue" },
  published: { label: "Published", tone: "green" },
  archived: { label: "Archived", tone: "grey" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export const MARKETING_STATUSES = {
  pending: { label: "Pending", tone: "sun" },
  published: { label: "Published", tone: "green" },
  hidden: { label: "Hidden", tone: "grey" },
  flagged: { label: "Flagged", tone: "coral" },
  rewarded: { label: "Rewarded", tone: "green" },
  rejected: { label: "Rejected", tone: "grey" },
  qualified: { label: "Qualified", tone: "blue" },
  expired: { label: "Expired", tone: "grey" },
  draft: { label: "Draft", tone: "draft" },
  scheduled: { label: "Scheduled", tone: "blue" },
  sending: { label: "Sending", tone: "sun" },
  sent: { label: "Sent", tone: "green" },
  synced: { label: "Synced", tone: "green" },
  cancelled: { label: "Cancelled", tone: "grey" },
  active: { label: "Active", tone: "green" },
  redeemed: { label: "Redeemed", tone: "grey" },
  void: { label: "Void", tone: "coral" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export /** Settings screens: services, rules, zones, users, integrations. */
const SETTING_STATUSES = {
  ONLINE: { label: "Bookable online", tone: "green" },
  OFFICE: { label: "Office only", tone: "blue" },
  ACTIVE: { label: "Active", tone: "green" },
  INACTIVE: { label: "Inactive", tone: "grey" },
  SCHEDULED: { label: "Scheduled change", tone: "sun" },
  INVITED: { label: "Invited", tone: "blue" },
  DEACTIVATED: { label: "Deactivated", tone: "grey" },
  SUSPENDED: { label: "Suspended", tone: "coral" },
  CONNECTED: { label: "Connected", tone: "green" },
  PARTIAL: { label: "Partly set up", tone: "sun" },
  OFF: { label: "Not set up", tone: "grey" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

const STATUS_MAPS = {
  job: JOB_STATUSES,
  invoice: INVOICE_STATUSES,
  ticket: TICKET_STATUSES,
  lead: LEAD_STATUSES,
  content: CONTENT_STATUSES,
  marketing: MARKETING_STATUSES,
  setting: SETTING_STATUSES,
} as const;

export type StatusKind = keyof typeof STATUS_MAPS;
export type StatusOf<K extends StatusKind> = keyof (typeof STATUS_MAPS)[K];

/** Resolve a status to its label and tone; unknown values fall back to a grey, title-cased label. */
export function resolveStatus(
  kind: StatusKind,
  status: string,
): { label: string; tone: StatusTone } {
  const map = STATUS_MAPS[kind] as Record<string, { label: string; tone: StatusTone }>;
  const hit = map[status];
  if (hit) return hit;
  const label = status.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  return { label, tone: "grey" };
}
