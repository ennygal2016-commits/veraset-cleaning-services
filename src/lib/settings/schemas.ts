/**
 * Editable JSON settings (Setting rows): one zod schema per key. The admin forms, the save service
 * and the readers share these, so a value saved in Settings is always one the app can read.
 * Unknown keys inside a value are kept (passthrough) so older readers' extra fields survive.
 */
import { z } from "zod";

const cents = z.coerce.number().int().min(0).max(10_000_000);
const bps = z.coerce.number().int().min(0).max(10_000);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)");

export const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export const DAY_LABELS: Record<(typeof DAY_KEYS)[number], string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

/** IANA zones offered in the company form (the business operates in Ontario; others for completeness). */
export const TIME_ZONES = [
  "America/Toronto",
  "America/Winnipeg",
  "America/Edmonton",
  "America/Vancouver",
  "America/Halifax",
  "America/St_Johns",
] as const;

export const companyProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    legalName: z.string().trim().max(160).optional().default(""),
    phone: z.string().trim().min(7).max(30),
    email: z.email().max(160),
    hstNumber: z.string().trim().max(40).optional().default(""),
    street: z.string().trim().max(160).optional().default(""),
    city: z.string().trim().max(80).optional().default(""),
    province: z.string().trim().max(2).optional().default("ON"),
    postalCode: z.string().trim().max(7).optional().default(""),
    timezone: z.enum(TIME_ZONES).default("America/Toronto"),
    currency: z.literal("CAD").default("CAD"),
    /** MediaAsset id (served at /media/{id}); empty = the built-in logo. */
    logoMediaId: z
      .union([z.uuid(), z.literal("")])
      .optional()
      .default(""),
  })
  .passthrough();

const dayHours = z.union([
  z
    .tuple([z.number().int().min(0).max(1440), z.number().int().min(0).max(1440)])
    .refine(([a, b]) => b > a, "Closing time must be after opening time"),
  z.null(),
]);
export const companyHoursSchema = z.object(
  Object.fromEntries(DAY_KEYS.map((d) => [d, dayHours])) as Record<
    (typeof DAY_KEYS)[number],
    typeof dayHours
  >,
);

export const taxSchema = z
  .object({
    name: z.string().trim().min(2).max(20),
    rateBps: bps,
    province: z.string().trim().length(2),
  })
  .passthrough();

export const cancellationSchema = z
  .object({ windowHours: z.coerce.number().int().min(0).max(336), feeBps: bps, minFeeCents: cents })
  .passthrough();
export const depositSchema = z
  .object({
    mode: z.enum(["card_on_file", "deposit", "preauth"]),
    depositBps: bps.default(0),
    preauthCents: cents.default(0),
  })
  .passthrough()
  .refine((v) => v.mode !== "deposit" || v.depositBps > 0, {
    message: "Enter a deposit percentage",
    path: ["depositBps"],
  })
  .refine((v) => v.mode !== "preauth" || v.preauthCents > 0, {
    message: "Enter a hold amount",
    path: ["preauthCents"],
  });
export const recleanSchema = z
  .object({
    claimWindowHours: z.coerce.number().int().min(1).max(168),
    billable: z.boolean().default(false),
  })
  .passthrough();
export const lockoutSchema = z.object({ feeCents: cents }).passthrough();
export const bookingSchema = z
  .object({
    arrivalWindowMinutes: z.coerce.number().int().min(30).max(480),
    windowStepMinutes: z.coerce.number().int().min(15).max(240).default(60),
    leadTimeHours: z.coerce.number().int().min(0).max(336),
    generateWeeksAhead: z.coerce.number().int().min(1).max(26),
    lateCheckInMinutes: z.coerce.number().int().min(5).max(120),
    travelBufferMinutes: z.coerce.number().int().min(0).max(120).default(30),
    maxDailyHours: z.coerce.number().int().min(1).max(14).default(8),
  })
  .passthrough();
export const geofenceSchema = z
  .object({ radiusMeters: z.coerce.number().int().min(25).max(2000) })
  .passthrough();
export const quietHoursSchema = z.object({ start: hhmm, end: hhmm }).passthrough();

/** Non-secret integration options (secrets stay in env). */
export const officeEmailSchema = z.object({ email: z.email().max(160) }).passthrough();
export const googleReviewSchema = z.object({ reviewUrl: z.url().max(300) }).passthrough();

/** Data retention (PIPEDA: keep personal information only as long as needed). 0 = keep forever. */
export const retentionSchema = z
  .object({
    jobPhotosMonths: z.coerce.number().int().min(0).max(120).default(12),
    messageLogMonths: z.coerce.number().int().min(0).max(120).default(24),
    webhookPayloadDays: z.coerce.number().int().min(0).max(3650).default(90),
    abandonedLeadMonths: z.coerce.number().int().min(0).max(120).default(12),
    chatTranscriptMonths: z.coerce.number().int().min(0).max(120).default(24),
    auditLogYears: z.coerce.number().int().min(0).max(25).default(7),
  })
  .passthrough();

export const SETTING_SCHEMAS = {
  "company.profile": companyProfileSchema,
  "company.hours": companyHoursSchema,
  tax: taxSchema,
  "policy.cancellation": cancellationSchema,
  "policy.deposit": depositSchema,
  "policy.reclean": recleanSchema,
  "policy.lockout": lockoutSchema,
  booking: bookingSchema,
  "staff.geofence": geofenceSchema,
  "notifications.quietHours": quietHoursSchema,
  "notifications.officeEmail": officeEmailSchema,
  "reviews.google": googleReviewSchema,
  retention: retentionSchema,
} as const;

export type SettingKey = keyof typeof SETTING_SCHEMAS;
export type SettingValue<K extends SettingKey> = z.output<(typeof SETTING_SCHEMAS)[K]>;

export const SETTING_LABELS: Record<SettingKey, string> = {
  "company.profile": "Company profile",
  "company.hours": "Business hours",
  tax: "Sales tax",
  "policy.cancellation": "Cancellation policy",
  "policy.deposit": "Deposit policy",
  "policy.reclean": "Re-clean policy",
  "policy.lockout": "Lockout fee",
  booking: "Booking and scheduling",
  "staff.geofence": "Check-in geofence",
  "notifications.quietHours": "SMS quiet hours",
  "notifications.officeEmail": "Office notification email",
  "reviews.google": "Google review link",
  retention: "Data retention",
};

export const isSettingKey = (k: string): k is SettingKey => k in SETTING_SCHEMAS;

/** "08:00" ⇄ 480 minutes after midnight (business hours are stored as minutes). */
export const toMinutes = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
export const fromMinutes = (n: number) =>
  `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
