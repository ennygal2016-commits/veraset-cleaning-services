import { z } from "zod";

import {
  BOOKING_FREQUENCIES,
  ENTRY_METHODS,
  HOME_TYPES,
  MAX_BATHS,
  MAX_BEDS,
  SIZE_BANDS,
} from "@/lib/booking";
import { normalizePostal } from "@/lib/postal";

import { emailField } from "./auth";

const keys = <T extends string>(list: readonly (readonly [T, ...string[]])[]) =>
  list.map(([k]) => k) as [T, ...T[]];

const postalField = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const p = normalizePostal(v);
    if (!p) ctx.addIssue({ code: "custom", message: "Enter a valid postal code, e.g. P3E 2C5" });
    return p ?? "";
  });

/** Inputs to quote(): what the price summary needs. */
export const quoteInputSchema = z.object({
  serviceSlug: z.string().trim().min(1).max(80),
  propertyType: z.enum(keys(HOME_TYPES)),
  sizeBand: z.enum(keys(SIZE_BANDS)),
  bedrooms: z.number().int().min(0).max(MAX_BEDS),
  bathrooms: z.number().int().min(1).max(MAX_BATHS),
  addOnSlugs: z.array(z.string().max(80)).max(12).default([]),
  dirtiness: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
  hasPets: z.boolean().default(false),
  frequency: z.enum(keys(BOOKING_FREQUENCIES)),
  windowStart: z.coerce.date().optional().nullable(),
  postalCode: postalField.optional(),
  promoCode: z
    .string()
    .trim()
    .max(40)
    .transform((v) => v.toUpperCase())
    .optional(),
});
export type QuoteInput = z.input<typeof quoteInputSchema>;
export type ParsedQuoteInput = z.output<typeof quoteInputSchema>;

/** Checkboxes arrive as true / "true" / "on" (react-hook-form, FormData) or false / missing. */
const checked = (v: unknown) => v === true || v === "true" || v === "on";

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  text(max)
    .optional()
    .transform((v) => (v ? v : undefined));

/** Step 4 contact, address and access details. */
export const bookingDetailsSchema = z.object({
  firstName: text(60).min(1, "Enter your first name"),
  lastName: text(60).min(1, "Enter your last name"),
  email: emailField,
  phone: text(30).refine((v) => {
    const d = v.replace(/\D/g, "");
    return d.length === 10 || (d.length === 11 && d.startsWith("1"));
  }, "Enter a 10-digit phone number"),
  line1: text(120).min(3, "Enter your street address"),
  line2: optionalText(60),
  city: text(60).min(2, "Enter your city"),
  entryMethod: z.enum(keys(ENTRY_METHODS)),
  accessCode: optionalText(60),
  alarmCode: optionalText(30),
  accessNotes: optionalText(500),
  instructions: optionalText(1000),
  smsOptIn: z.preprocess(checked, z.boolean()).default(true),
  marketingOptIn: z.preprocess(checked, z.boolean()).default(false),
  agreeTerms: z.preprocess(
    checked,
    z.literal(true, { message: "Please accept the booking terms" }),
  ),
});
export type BookingDetails = z.input<typeof bookingDetailsSchema>;

export const bookingRequestSchema = z.object({
  key: z.string().regex(/^[a-zA-Z0-9-]{8,64}$/, "Invalid booking key"),
  quote: quoteInputSchema.extend({ windowStart: z.coerce.date(), postalCode: postalField }),
  details: bookingDetailsSchema,
  /** Friend's referral code from /book?ref= (silently ignored when unknown or not a new client) */
  referralCode: z.string().trim().max(40).optional(),
  /** Gift card entered at checkout; applied when the visit is invoiced */
  giftCardCode: z.string().trim().max(40).optional(),
});
export type BookingRequest = z.input<typeof bookingRequestSchema>;

export const waitlistSchema = z.object({
  postalCode: postalField,
  firstName: text(60).min(1, "Enter your first name"),
  email: emailField,
  serviceSlug: optionalText(80),
});
