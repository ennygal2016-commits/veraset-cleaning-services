import { z } from "zod";

import { normalizePostal } from "@/lib/postal";

import { emailField } from "./auth";

export const PROPERTY_TYPES = [
  ["HOUSE", "House"],
  ["CONDO", "Condo"],
  ["APARTMENT", "Apartment"],
  ["OFFICE", "Office"],
  ["COMMERCIAL", "Commercial / retail"],
  ["OTHER", "Other"],
] as const;

export const QUOTE_FREQUENCIES = [
  ["ONE_TIME", "One-time"],
  ["WEEKLY", "Weekly"],
  ["BIWEEKLY", "Bi-weekly"],
  ["MONTHLY", "Monthly"],
] as const;

const RESIDENTIAL = new Set(["HOUSE", "CONDO", "APARTMENT"]);
export const isResidentialType = (t: string) => RESIDENTIAL.has(t);

const phoneField = z
  .string()
  .trim()
  .refine(
    (v) => v.replace(/\D/g, "").length >= 10 && v.replace(/\D/g, "").length <= 11,
    "Enter a 10-digit phone number",
  );

/** Checkbox values arrive as true / "true" (react-hook-form, FormData) or false / missing. */
const checked = (v: unknown) => v === true || v === "true" || v === "on";
const mustAgree = (message: string) => z.preprocess(checked, z.literal(true, { message }));
const flag = z.preprocess(checked, z.boolean());

const optionalInt = (min: number, max: number) =>
  z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
    z.number().int().min(min).max(max).optional(),
  );

/** PRD §4 quote/contact fields. Photos travel separately as files. */
export const quoteSchema = z
  .object({
    name: z.string().trim().min(2, "Enter your name").max(120),
    email: emailField,
    phone: phoneField,
    propertyType: z.enum(PROPERTY_TYPES.map(([v]) => v) as [string, ...string[]], {
      message: "Choose a property type",
    }),
    serviceSlug: z.string().min(1, "Choose a service").max(80),
    frequency: z.enum(QUOTE_FREQUENCIES.map(([v]) => v) as [string, ...string[]], {
      message: "Choose how often",
    }),
    postalCode: z
      .string()
      .trim()
      .refine((v) => normalizePostal(v) !== null, "Enter a valid postal code, e.g. P3E 2C5"),
    sqft: optionalInt(100, 200_000),
    bedrooms: optionalInt(0, 12),
    bathrooms: optionalInt(0, 12),
    preferredDate: z
      .string()
      .optional()
      .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Choose a date"),
    message: z.string().trim().max(2000).optional(),
    consent: mustAgree("Please agree so we can contact you"),
    joinWaitlist: flag.optional(),
    /** Honeypot: hidden from people, filled by bots. */
    website: z.string().max(0).optional().or(z.string()),
    turnstileToken: z.string().max(4096).optional(),
  })
  .refine((v) => !isResidentialType(v.propertyType) || v.bedrooms !== undefined, {
    path: ["bedrooms"],
    message: "How many bedrooms?",
  })
  .refine((v) => !isResidentialType(v.propertyType) || v.bathrooms !== undefined, {
    path: ["bathrooms"],
    message: "How many bathrooms?",
  });

export type QuoteInput = z.input<typeof quoteSchema>;
export type QuoteData = z.output<typeof quoteSchema>;

export const applicationSchema = z.object({
  firstName: z.string().trim().min(1, "Enter your first name").max(80),
  lastName: z.string().trim().min(1, "Enter your last name").max(80),
  email: emailField,
  phone: phoneField,
  role: z.string().trim().min(1, "Choose a role").max(120),
  city: z.string().trim().min(2, "Where do you live?").max(80),
  availability: z.preprocess(
    (v) => (Array.isArray(v) ? v : v ? [v] : []),
    z.array(z.string()).min(1, "Pick at least one"),
  ),
  experience: z.string().trim().max(2000).optional(),
  languages: z.string().trim().max(200).optional(),
  hasVehicle: flag.default(false),
  eligibleToWork: mustAgree("You must be legally entitled to work in Canada"),
  consent: mustAgree("Please agree so we can contact you"),
  website: z.string().optional(),
  turnstileToken: z.string().max(4096).optional(),
});

export type ApplicationInput = z.input<typeof applicationSchema>;
export const AVAILABILITY = ["Weekday days", "Weekday evenings", "Saturdays", "Sundays"] as const;
