/** Static reference data for the seed. Prices are SAMPLE values (PRD open question: final price list). */
import type { Frequency, SizeBand } from "@prisma/client";

export const CITIES = [
  {
    slug: "sudbury",
    name: "Sudbury",
    lat: 46.4917,
    lng: -80.993,
    neighbourhoods: [
      "Downtown",
      "New Sudbury",
      "South End",
      "Minnow Lake",
      "Lockerby",
      "Flour Mill",
    ],
  },
  {
    slug: "valley-east",
    name: "Valley East",
    lat: 46.6406,
    lng: -80.9264,
    neighbourhoods: ["Hanmer", "Val Caron", "Val Thérèse", "Blezard Valley", "Capreol"],
  },
  {
    slug: "lively",
    name: "Lively",
    lat: 46.4369,
    lng: -81.1468,
    neighbourhoods: ["Lively", "Naughton", "Whitefish", "Copper Cliff"],
  },
  {
    slug: "chelmsford",
    name: "Chelmsford",
    lat: 46.5797,
    lng: -81.1997,
    neighbourhoods: ["Chelmsford", "Azilda", "Dowling", "Onaping"],
  },
  {
    slug: "garson",
    name: "Garson",
    lat: 46.5639,
    lng: -80.86,
    neighbourhoods: ["Garson", "Falconbridge", "Coniston", "Skead"],
  },
] as const;

/**
 * Zones by FSA prefix. Sudbury proper is split so capacity can be planned per area; P0M is the
 * rural FSA shared by Chelmsford, Azilda, Copper Cliff, Coniston, Capreol and the other outlying
 * communities.
 */
export const ZONES = [
  {
    city: "sudbury",
    code: "SUD-N",
    name: "New Sudbury",
    color: "#0E7C66",
    fsas: ["P3A", "P3B"],
  },
  {
    city: "sudbury",
    code: "SUD-C",
    name: "Downtown & South End",
    color: "#1D4ED8",
    fsas: ["P3C", "P3E", "P3G"],
  },
  {
    city: "valley-east",
    code: "VAL",
    name: "Valley East",
    color: "#C2410C",
    fsas: ["P3N", "P3P"],
  },
  {
    city: "lively",
    code: "LIV",
    name: "Lively & Walden",
    color: "#7C3AED",
    fsas: ["P3Y"],
  },
  {
    city: "chelmsford",
    code: "RUR",
    name: "Chelmsford & outlying communities",
    color: "#0891B2",
    fsas: ["P0M"],
  },
  {
    city: "garson",
    code: "GAR",
    name: "Garson & Nickel Centre",
    color: "#0E7C66",
    fsas: ["P3L"],
  },
] as const;

export type ServiceSlug =
  | "regular-cleaning"
  | "deep-cleaning"
  | "move-in-move-out-cleaning"
  | "airbnb-turnover-cleaning"
  | "post-construction-cleaning";

/** Booking design: Regular clean "Upkeep", Deep clean "Top to bottom", Move-in / out "Empty home", Airbnb turnover "Between guests". */
export const SERVICES = [
  {
    slug: "regular-cleaning",
    name: "Regular clean",
    short: "Upkeep",
    category: "RESIDENTIAL",
    model: "SIZE_BAND",
    online: true,
    team: 2,
  },
  {
    slug: "deep-cleaning",
    name: "Deep clean",
    short: "Top to bottom",
    category: "RESIDENTIAL",
    model: "SIZE_BAND",
    online: true,
    team: 2,
  },
  {
    slug: "move-in-move-out-cleaning",
    name: "Move-in / out",
    short: "Empty home",
    category: "RESIDENTIAL",
    model: "SIZE_BAND",
    online: true,
    team: 2,
  },
  {
    slug: "airbnb-turnover-cleaning",
    name: "Airbnb turnover",
    short: "Between guests",
    category: "RESIDENTIAL",
    model: "SIZE_BAND",
    online: true,
    team: 1,
  },
  {
    slug: "post-construction-cleaning",
    name: "Post-construction clean",
    short: "Dust and debris",
    category: "RESIDENTIAL",
    model: "SIZE_BAND",
    online: false,
    team: 3,
    skill: "post-construction",
  },
  {
    slug: "office-cleaning",
    name: "Office cleaning",
    short: "After hours",
    category: "COMMERCIAL",
    model: "HOURLY",
    online: false,
    team: 2,
  },
  {
    slug: "commercial-cleaning",
    name: "Commercial cleaning",
    short: "Retail, clinics, common areas",
    category: "COMMERCIAL",
    model: "HOURLY",
    online: false,
    team: 2,
  },
] as const;

export const ADD_ONS = [
  { slug: "inside-oven", name: "Inside oven", priceCents: 3500, extraMinutes: 60 },
  { slug: "inside-fridge", name: "Inside fridge", priceCents: 3000, extraMinutes: 30 },
  { slug: "interior-windows", name: "Interior windows", priceCents: 4500, extraMinutes: 45 },
  { slug: "baseboards", name: "Baseboards", priceCents: 4000, extraMinutes: 45 },
  { slug: "inside-cabinets", name: "Inside cabinets", priceCents: 4500, extraMinutes: 60 },
  { slug: "laundry", name: "Laundry (wash & fold)", priceCents: 2500, extraMinutes: 30 },
  { slug: "balcony", name: "Balcony sweep", priceCents: 3000, extraMinutes: 30 },
] as const;

const bands = (v: [number, number, number, number, number]): Record<SizeBand, number> => ({
  UNDER_1000: v[0],
  SQFT_1000_1499: v[1],
  SQFT_1500_1999: v[2],
  SQFT_2000_2999: v[3],
  SQFT_3000_PLUS: v[4],
});

/**
 * Calibrated to the booking screen: Regular, 2 bed · 1 bath, under 1,000 sq ft, bi-weekly, +inside oven
 * → base $174, add-ons $35, discount −$21, HST $24, total $212; est. 3.8 h with a team of 2.
 */
export const PRICING: Record<
  ServiceSlug,
  {
    base: Record<SizeBand, number>;
    perBedroom: number;
    perBathroom: number;
    minutes: { base: Record<SizeBand, number>; perBedroom: number; perBathroom: number };
  }
> = {
  "regular-cleaning": {
    base: bands([11400, 13400, 15900, 18900, 22900]),
    perBedroom: 2000,
    perBathroom: 2000,
    minutes: { base: bands([216, 246, 276, 336, 396]), perBedroom: 60, perBathroom: 60 },
  },
  "deep-cleaning": {
    base: bands([18900, 21900, 25900, 30900, 36900]),
    perBedroom: 3000,
    perBathroom: 3500,
    minutes: { base: bands([330, 380, 430, 520, 620]), perBedroom: 75, perBathroom: 90 },
  },
  "move-in-move-out-cleaning": {
    base: bands([21900, 24900, 28900, 34900, 41900]),
    perBedroom: 3500,
    perBathroom: 3500,
    minutes: { base: bands([360, 410, 470, 560, 660]), perBedroom: 80, perBathroom: 90 },
  },
  "airbnb-turnover-cleaning": {
    base: bands([9900, 11900, 13900, 16900, 19900]),
    perBedroom: 1500,
    perBathroom: 2000,
    minutes: { base: bands([120, 150, 180, 220, 270]), perBedroom: 30, perBathroom: 40 },
  },
  "post-construction-cleaning": {
    base: bands([29900, 34900, 39900, 47900, 57900]),
    perBedroom: 4000,
    perBathroom: 4000,
    minutes: { base: bands([480, 560, 640, 760, 900]), perBedroom: 90, perBathroom: 90 },
  },
};

/** Booking design: weekly −15%, bi-weekly −10%, monthly −5% (every 4 weeks treated as monthly). */
export const FREQUENCY_DISCOUNT_BPS: Partial<Record<Frequency, number>> = {
  WEEKLY: 1500,
  BIWEEKLY: 1000,
  EVERY_4_WEEKS: 500,
  MONTHLY: 500,
};

export const SIZE_BAND_SQFT: Record<SizeBand, number> = {
  UNDER_1000: 850,
  SQFT_1000_1499: 1250,
  SQFT_1500_1999: 1750,
  SQFT_2000_2999: 2400,
  SQFT_3000_PLUS: 3400,
};

/** Rooms from the "Room by room checklist" on the deep-cleaning service page. */
export const DEEP_CHECKLIST: Record<string, string[]> = {
  Kitchen: [
    "Counters, backsplash and sink scrubbed",
    "Cabinet fronts and handles wiped",
    "Stovetop degreased",
    "Outside of appliances polished",
    "Floors vacuumed and mopped",
  ],
  Bathrooms: [
    "Tub, shower and tiles descaled",
    "Toilet cleaned inside and out",
    "Mirrors and fixtures shined",
    "Vanity and drawers wiped",
    "Grout spot-scrubbed",
  ],
  "Bedrooms & living": [
    "Dusting high and low",
    "Baseboards and door frames",
    "Light switches and handles",
    "Under furniture where reachable",
    "Beds made on request",
  ],
  Throughout: [
    "Window sills and tracks",
    "Vents and light fixtures dusted",
    "Garbage removed",
    "Floors vacuumed edge to edge",
    "Final walkthrough checklist",
  ],
};

export const REGULAR_CHECKLIST: Record<string, string[]> = {
  Kitchen: [
    "Counters & backsplash",
    "Sink and faucet",
    "Outside of appliances",
    "Inside microwave",
    "Floors vacuumed and mopped",
  ],
  Bathrooms: ["Toilet, tub and shower", "Mirrors and fixtures", "Vanity wiped", "Floors washed"],
  "Bedrooms & living": [
    "Dust reachable surfaces",
    "Make beds",
    "Tidy and straighten",
    "Vacuum carpets and rugs",
  ],
  Throughout: ["Empty garbage and recycling", "Floors vacuumed", "Final walkthrough"],
};
