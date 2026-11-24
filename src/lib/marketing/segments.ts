/**
 * Campaign audience rules (pure). Consent is NOT a rule: every audience is intersected with
 * "marketing email consent and not unsubscribed" by the resolver, so no segment can include
 * someone who said no (CASL).
 */
import { z } from "zod";

export const SEGMENT_FREQUENCIES = ["WEEKLY", "BIWEEKLY", "EVERY_4_WEEKS", "MONTHLY"] as const;

export const segmentRulesSchema = z.object({
  clientTypes: z
    .array(z.enum(["RESIDENTIAL", "COMMERCIAL"]))
    .max(2)
    .default([]),
  cityIds: z.array(z.uuid()).max(50).default([]),
  /** any = ignore; active = has an active recurring plan; none = no active plan */
  plan: z.enum(["any", "active", "none"]).default("any"),
  frequencies: z.array(z.enum(SEGMENT_FREQUENCIES)).max(4).default([]),
  /** Booked one-time cleans only (never had a recurring plan) */
  oneTimeOnly: z.boolean().default(false),
  /** Last completed clean more than N days ago ("not seen in 90 days") */
  notSeenDays: z.number().int().min(1).max(3650).nullable().default(null),
  /** Last completed clean within N days */
  seenWithinDays: z.number().int().min(1).max(3650).nullable().default(null),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});

export type SegmentRules = z.output<typeof segmentRulesSchema>;
export type SegmentRulesInput = z.input<typeof segmentRulesSchema>;

export const EMPTY_RULES: SegmentRules = segmentRulesSchema.parse({});

export function parseRules(raw: unknown): SegmentRules {
  return segmentRulesSchema.safeParse(raw ?? {}).data ?? EMPTY_RULES;
}

export function checkRules(r: SegmentRules): string | null {
  if (r.notSeenDays && r.seenWithinDays && r.seenWithinDays >= r.notSeenDays)
    return '"Seen within" must be shorter than "not seen in".';
  if (r.oneTimeOnly && r.plan === "active")
    return "One-time clients can't also have an active plan.";
  if (r.frequencies.length && r.plan === "none")
    return "Plan frequency needs clients with an active plan.";
  return null;
}

const FREQ_LABEL: Record<(typeof SEGMENT_FREQUENCIES)[number], string> = {
  WEEKLY: "weekly",
  BIWEEKLY: "bi-weekly",
  EVERY_4_WEEKS: "every-4-weeks",
  MONTHLY: "monthly",
};

/** Plain-English summary, e.g. "One-time residential clients in Toronto, not seen in 90 days". */
export function describeRules(r: SegmentRules, cityNames: Record<string, string> = {}): string {
  const who: string[] = [];
  if (r.oneTimeOnly) who.push("one-time");
  if (r.clientTypes.length === 1)
    who.push(r.clientTypes[0] === "RESIDENTIAL" ? "residential" : "commercial");
  let s = `${who.length ? who.join(" ") + " clients" : "All clients"}`;
  s = s.charAt(0).toUpperCase() + s.slice(1);
  const parts: string[] = [];
  if (r.plan === "active")
    parts.push(
      r.frequencies.length
        ? `on a ${r.frequencies.map((f) => FREQ_LABEL[f]).join(" or ")} plan`
        : "with an active plan",
    );
  if (r.plan === "none") parts.push("without an active plan");
  if (r.cityIds.length)
    parts.push(`in ${r.cityIds.map((id) => cityNames[id] ?? "a chosen city").join(", ")}`);
  if (r.notSeenDays) parts.push(`not seen in ${r.notSeenDays} days`);
  if (r.seenWithinDays) parts.push(`cleaned in the last ${r.seenWithinDays} days`);
  if (r.tags.length) parts.push(`tagged ${r.tags.join(", ")}`);
  return [s, ...parts].join(", ") + " · marketing consent only";
}
