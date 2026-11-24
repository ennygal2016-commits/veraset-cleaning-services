/**
 * Home page copy, stored in CmsPage(slug "home").blocks as one object and validated here.
 * HOME_DEFAULTS seeds the database and is the fallback if the stored content is missing/invalid.
 */
import { z } from "zod";

const card = z.object({
  title: z.string(),
  text: z.string(),
  bullets: z.array(z.string()),
  cta: z.string(),
});

export const homeContentSchema = z.object({
  hero: z.object({
    eyebrow: z.string(),
    titleLead: z.string(),
    titleHighlight: z.string(),
    intro: z.string(),
    trust: z.array(z.string()).max(4),
  }),
  split: z.object({ eyebrow: z.string(), title: z.string(), homes: card, businesses: card }),
  services: z.object({ eyebrow: z.string(), title: z.string() }),
  howItWorks: z.object({
    eyebrow: z.string(),
    title: z.string(),
    steps: z.array(z.object({ title: z.string(), text: z.string() })).length(3),
  }),
  whyUs: z.object({
    eyebrow: z.string(),
    title: z.string(),
    text: z.string(),
    cta: z.string(),
    tiles: z.array(z.object({ title: z.string(), text: z.string() })).max(6),
  }),
  plans: z.object({ eyebrow: z.string(), title: z.string(), note: z.string() }),
  reviews: z.object({ eyebrow: z.string(), title: z.string(), note: z.string() }),
  areas: z.object({ eyebrow: z.string(), title: z.string(), note: z.string() }),
  faq: z.object({ eyebrow: z.string(), title: z.string() }),
  cta: z.object({ title: z.string(), text: z.string() }),
});

export type HomeContent = z.infer<typeof homeContentSchema>;

export const HOME_DEFAULTS: HomeContent = {
  hero: {
    eyebrow: "Homes & offices across Sudbury and surrounding communities",
    titleLead: "A spotless space,",
    titleHighlight: "booked in a minute.",
    intro:
      "Regular, deep and office cleaning by vetted, insured local cleaners. See your price instantly, pick a time, and manage everything from your account.",
    trust: ["Insured & bonded", "Background-checked cleaners", "24-hour re-clean guarantee"],
  },
  split: {
    eyebrow: "Residential & commercial",
    title: "Every space needs a different clean. We plan yours around it.",
    homes: {
      title: "For homes",
      text: "Houses, condos and apartments. Book a one-time deep clean or set up regular visits that fit your routine.",
      bullets: [
        "Regular house cleaning",
        "One-time deep clean",
        "Move-in / move-out",
        "Airbnb turnovers",
      ],
      cta: "Book a home clean",
    },
    businesses: {
      title: "For businesses",
      text: "Offices, clinics, retail and common areas. Cleaning scheduled around your hours, with one monthly invoice.",
      bullets: [
        "After-hours office cleaning",
        "Recurring contracts",
        "Site walkthrough & quote",
        "Supervisor inspections",
      ],
      cta: "Request a business quote",
    },
  },
  services: { eyebrow: "Services", title: "Pick a service. Add what you need." },
  howItWorks: {
    eyebrow: "How it works",
    title: "Three steps. No phone tag.",
    steps: [
      {
        title: "Tell us about your space",
        text: "Rooms, size, pets and what matters most. Your price updates as you go.",
      },
      {
        title: "Pick a time that works",
        text: "Choose a 2-hour arrival window. One-time, weekly, bi-weekly or monthly.",
      },
      {
        title: "Relax. We'll handle it.",
        text: "Get reminders and an on-the-way text, then a photo report when we're done.",
      },
    ],
  },
  whyUs: {
    eyebrow: "Why Brightnest",
    title: "Cleaning you don't have to manage.",
    text: "Clear details up front, the same trusted team each visit, and an account where you can change anything in seconds.",
    cta: "Get my instant price",
    tiles: [
      { title: "Every property type", text: "Condos, houses, offices and commercial spaces." },
      {
        title: "Built around your priorities",
        text: "Room-by-room notes your team sees before arriving.",
      },
      { title: "One-time or recurring", text: "Skip, pause or change frequency any time." },
      {
        title: "Clear details up front",
        text: "Price, arrival window and checklist before you book.",
      },
      { title: "Photo report after each visit", text: "See what was done and rate your clean." },
      {
        title: "Local Sudbury teams",
        text: "Cleaners assigned by area for reliable arrival times.",
      },
    ],
  },
  plans: {
    eyebrow: "Plans",
    title: "Save more when we come back regularly.",
    note: "Recurring discounts are applied automatically to every visit after the first.",
  },
  reviews: {
    eyebrow: "Reviews",
    title: "From verified bookings.",
    note: "Pulled from post-clean ratings and Google",
  },
  areas: {
    eyebrow: "Service areas",
    title: "Local teams across Greater Sudbury.",
    note: "We also serve Azilda, Copper Cliff, Coniston, Falconbridge, Capreol and nearby communities. Outside these areas? Enter your postal code and join the waitlist.",
  },
  faq: { eyebrow: "FAQs", title: "Good questions." },
  cta: {
    title: "Ready for a cleaner week?",
    text: "Instant price for homes. A same-day quote for businesses.",
  },
};

export function parseHomeContent(value: unknown): HomeContent {
  const parsed = homeContentSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  if (value !== undefined)
    console.warn(
      "[content] home content invalid, using defaults:",
      parsed.error.issues[0]?.message,
    );
  return HOME_DEFAULTS;
}
