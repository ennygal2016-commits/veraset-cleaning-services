/**
 * CRM pipeline rules (pure; safe in client components): columns and labels per pipeline,
 * allowed moves, response-SLA state and the lead "type" chip.
 */
export const PIPELINE_STATUSES = [
  "NEW",
  "CONTACTED",
  "WALKTHROUGH_BOOKED",
  "QUOTE_SENT",
  "WON",
  "LOST",
] as const;
export type PipelineStatus = (typeof PIPELINE_STATUSES)[number];
export type Pipeline = "SALES" | "HIRING";

export const STATUS_LABEL: Record<Pipeline, Record<PipelineStatus, string>> = {
  SALES: {
    NEW: "New",
    CONTACTED: "Contacted",
    WALKTHROUGH_BOOKED: "Walkthrough booked",
    QUOTE_SENT: "Quote sent",
    WON: "Won",
    LOST: "Lost",
  },
  HIRING: {
    NEW: "Applied",
    CONTACTED: "Screening",
    WALKTHROUGH_BOOKED: "Interview booked",
    QUOTE_SENT: "Offer sent",
    WON: "Hired",
    LOST: "Not hired",
  },
};

export const SOURCE_LABEL: Record<string, string> = {
  WEBSITE_FORM: "Website",
  BOOKING_ABANDONED: "Abandoned booking",
  WAITLIST: "Waitlist",
  PHONE: "Phone",
  CHAT: "Chat",
  REFERRAL: "Referral",
  GOOGLE_LSA: "Google LSA",
  FACEBOOK: "Facebook",
  CAREERS_FORM: "Careers form",
  OTHER: "Other",
};

export const LOST_REASONS = [
  "Price too high",
  "Went with a competitor",
  "No response",
  "Outside service area",
  "Timing didn't work",
  "Not a fit",
  "Other",
] as const;

export type MoveCheck = { ok: true } | { ok: false; error: string };

/** Lost needs a reason; a converted lead stays Won; leads only move between pipeline columns. */
export function checkMove(
  lead: { status: string; convertedAt?: Date | string | null },
  to: string,
  lostReason?: string | null,
): MoveCheck {
  if (!(PIPELINE_STATUSES as readonly string[]).includes(to))
    return { ok: false, error: "Unknown pipeline stage." };
  if (lead.status === to) return { ok: false, error: "The lead is already in that stage." };
  if (lead.convertedAt && to !== "WON")
    return { ok: false, error: "This lead is already a client and can't leave Won." };
  if (to === "LOST" && !lostReason?.trim())
    return { ok: false, error: "Give a reason for losing this lead." };
  return { ok: true };
}

export type SlaState =
  | { kind: "none" }
  | { kind: "met"; at: Date }
  | { kind: "running"; dueAt: Date; minutesLeft: number }
  | { kind: "breached"; dueAt: Date; minutesOver: number };

/** First-response SLA: met on the first response; otherwise running until slaDueAt, then breached. */
export function slaState(
  lead: { slaDueAt: Date | string | null; firstRespondedAt: Date | string | null; status: string },
  now: Date = new Date(),
): SlaState {
  if (lead.firstRespondedAt) return { kind: "met", at: new Date(lead.firstRespondedAt) };
  if (
    !lead.slaDueAt ||
    lead.status === "WAITLIST" ||
    lead.status === "LOST" ||
    lead.status === "WON"
  )
    return { kind: "none" };
  const dueAt = new Date(lead.slaDueAt);
  const diff = Math.round((dueAt.getTime() - now.getTime()) / 60_000);
  return diff >= 0
    ? { kind: "running", dueAt, minutesLeft: diff }
    : { kind: "breached", dueAt, minutesOver: -diff };
}

export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 48) return m ? `${h} h ${m} min` : `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

/** Card/table chip: Residential or Commercial from the property type (or company name). */
export function leadType(l: {
  propertyType?: string | null;
  companyName?: string | null;
  pipeline?: string;
}): "Residential" | "Commercial" | "Applicant" {
  if (l.pipeline === "HIRING") return "Applicant";
  if (l.companyName || ["OFFICE", "RETAIL", "CLINIC", "COMMERCIAL"].includes(l.propertyType ?? ""))
    return "Commercial";
  return "Residential";
}
