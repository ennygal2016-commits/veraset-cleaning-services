/**
 * Support inbox rules (pure; safe in client components): SLA policy lookup and state, CASL SMS
 * keywords, ticket references in email subjects, quoted-reply stripping.
 */

export const TICKET_TYPES = [
  "COMPLAINT",
  "RECLEAN",
  "DAMAGE",
  "BILLING",
  "LOST_AND_FOUND",
  "SCHEDULE_CHANGE",
  "GENERAL",
] as const;
export const TICKET_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export const TICKET_CHANNELS = [
  "PORTAL",
  "EMAIL",
  "SMS",
  "CHAT",
  "PHONE",
  "RATING",
  "STAFF_APP",
] as const;
export type TicketTypeValue = (typeof TICKET_TYPES)[number];
export type PriorityValue = (typeof TICKET_PRIORITIES)[number];

export const TYPE_LABEL: Record<TicketTypeValue, string> = {
  COMPLAINT: "Complaint",
  RECLEAN: "Re-clean",
  DAMAGE: "Damage",
  BILLING: "Billing",
  LOST_AND_FOUND: "Lost item",
  SCHEDULE_CHANGE: "Schedule change",
  GENERAL: "General",
};
export const CHANNEL_LABEL: Record<(typeof TICKET_CHANNELS)[number], string> = {
  PORTAL: "Portal",
  EMAIL: "Email",
  SMS: "SMS",
  CHAT: "Website chat",
  PHONE: "Phone",
  RATING: "Rating",
  STAFF_APP: "Staff app",
};
export const PRIORITY_LABEL: Record<PriorityValue, string> = {
  LOW: "Low",
  NORMAL: "Normal",
  HIGH: "High",
  URGENT: "Urgent",
};

export type SlaPolicy = {
  /** Hours to resolve by priority (default for every type) */
  ticketHours: Record<PriorityValue, number>;
  /** Per-type overrides, e.g. { DAMAGE: { NORMAL: 8 } } */
  typeHours: Partial<Record<TicketTypeValue, Partial<Record<PriorityValue, number>>>>;
  /** "SLA risk" = due within this many minutes */
  atRiskMinutes: number;
};

export const DEFAULT_SLA: SlaPolicy = {
  ticketHours: { URGENT: 2, HIGH: 8, NORMAL: 24, LOW: 72 },
  typeHours: {},
  atRiskMinutes: 120,
};

export function parseSlaPolicy(raw: unknown): SlaPolicy {
  const v = (raw ?? {}) as Partial<SlaPolicy>;
  const hours = (x: unknown) => (typeof x === "number" && x > 0 && x <= 24 * 30 ? x : undefined);
  const ticketHours = { ...DEFAULT_SLA.ticketHours };
  for (const p of TICKET_PRIORITIES) ticketHours[p] = hours(v.ticketHours?.[p]) ?? ticketHours[p];
  const typeHours: SlaPolicy["typeHours"] = {};
  for (const t of TICKET_TYPES) {
    const row = v.typeHours?.[t];
    if (!row) continue;
    const clean = Object.fromEntries(
      TICKET_PRIORITIES.flatMap((p) => (hours(row[p]) ? [[p, hours(row[p])!]] : [])),
    );
    if (Object.keys(clean).length) typeHours[t] = clean;
  }
  return {
    ticketHours,
    typeHours,
    atRiskMinutes: hours((v.atRiskMinutes ?? 0) / 60)
      ? v.atRiskMinutes!
      : DEFAULT_SLA.atRiskMinutes,
  };
}

/** Hours allowed for a ticket: the type's override for this priority, else the priority default. */
export const slaHours = (p: SlaPolicy, type: string, priority: PriorityValue) =>
  p.typeHours[type as TicketTypeValue]?.[priority] ?? p.ticketHours[priority];

export type SlaState = "met" | "breached" | "at_risk" | "ok" | "none";

export function slaState(
  t: { status: string; slaDueAt: Date | null; resolvedAt?: Date | null },
  now: Date,
  atRiskMinutes: number,
): SlaState {
  if (!t.slaDueAt) return "none";
  if (t.status === "RESOLVED" || t.status === "CLOSED")
    return t.resolvedAt && t.resolvedAt > t.slaDueAt ? "breached" : "met";
  const left = t.slaDueAt.getTime() - now.getTime();
  if (left < 0) return "breached";
  return left <= atRiskMinutes * 60_000 ? "at_risk" : "ok";
}

/** "2 h 15 m left", "40 m overdue", "3 d left". */
export function slaCountdown(dueAt: Date, now: Date) {
  const ms = dueAt.getTime() - now.getTime();
  const m = Math.round(Math.abs(ms) / 60_000);
  const text =
    m >= 2 * 24 * 60
      ? `${Math.round(m / 1440)} d`
      : m >= 60
        ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ""}`
        : `${m} m`;
  return ms >= 0 ? `${text} left` : `${text} overdue`;
}

// ── SMS keywords (CASL + carrier rules). Twilio also honours these on its side. ─────────────────
const STOP = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "ARRET", "ARRÊT"]);
const START = new Set(["START", "YES", "UNSTOP", "SUBSCRIBE"]);
const HELP = new Set(["HELP", "INFO", "AIDE"]);

/** The keyword if the whole message is one (case-insensitive, punctuation ignored), else null. */
export function smsKeyword(body: string): "STOP" | "START" | "HELP" | null {
  const w = body
    .trim()
    .toUpperCase()
    .replace(/[.!?\s]+$/g, "");
  if (STOP.has(w)) return "STOP";
  if (START.has(w)) return "START";
  if (HELP.has(w)) return "HELP";
  return null;
}

// ── Email threading ──────────────────────────────────────────────────────────────────────────────
export const ticketRef = (number: number) => `[T-${number}]`;

/** Ticket number from a subject like "Re: [T-1042] Missed the oven" (null when absent). */
export function ticketNumberFromSubject(subject: string | null | undefined): number | null {
  const m = /\[T-(\d{1,9})\]/i.exec(subject ?? "");
  return m ? Number(m[1]) : null;
}

/** Drops the quoted history under a reply ("On … wrote:", "-----Original Message-----", "> …"). */
export function stripQuotedReply(text: string) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const cut = lines.findIndex(
    (l) =>
      /^On .+wrote:\s*$/i.test(l.trim()) ||
      /^-{2,}\s*Original Message\s*-{2,}/i.test(l.trim()) ||
      /^From: .+/i.test(l.trim()) ||
      /^Le .+a écrit\s*:\s*$/i.test(l.trim()),
  );
  const kept = (cut >= 0 ? lines.slice(0, cut) : lines).filter((l) => !l.startsWith(">"));
  return kept.join("\n").trim();
}
