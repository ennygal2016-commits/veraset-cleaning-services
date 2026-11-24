/** Marketing content: service copy, service FAQs, city intros, CMS pages, settings. */
import type { Prisma, PrismaClient } from "@prisma/client";

import { HOME_DEFAULTS } from "../../src/lib/content/home";
import { PLACEHOLDER_DEFAULTS } from "../../src/lib/content/settings";

import { PAGES } from "./pages";

const SERVICE_COPY: Record<string, Prisma.ServiceUpdateInput> = {
  "regular-cleaning": {
    eyebrow: "Residential · Recurring",
    heroTitle: "Regular cleaning that keeps your home reset.",
    heroIntro:
      "Weekly, bi-weekly or monthly visits from the same small team, following your room-by-room notes every time.",
    cardDescription: "Weekly, bi-weekly or monthly visits that keep your home consistently fresh.",
    typicalHoursMin: 2,
    typicalHoursMax: 3,
    ctaTitle: "See your regular-clean price in under a minute.",
    ctaText: "Pick a frequency and the discount applies to every visit.",
    seoTitle: "Regular House Cleaning in Sudbury & Area",
    seoDescription:
      "Weekly, bi-weekly or monthly home cleaning by vetted, insured cleaners. Instant online price and booking.",
  },
  "deep-cleaning": {
    eyebrow: "Residential · One-time",
    heroTitle: "Deep cleaning for every corner you've been avoiding.",
    heroIntro:
      "A detailed top-to-bottom clean for houses, condos and apartments. Ideal before guests, after a busy season, or as a first visit before regular cleaning.",
    cardDescription: "Top-to-bottom detail: baseboards, inside appliances, built-up grime.",
    typicalHoursMin: 4,
    typicalHoursMax: 6,
    ctaTitle: "See your deep-clean price in under a minute.",
    ctaText: "Then switch to bi-weekly and save on every visit after.",
    seoTitle: "Deep Cleaning Services in Sudbury & Area",
    seoDescription:
      "Detailed top-to-bottom deep cleaning for houses, condos and apartments. Room-by-room checklist, instant price, online booking.",
  },
  "move-in-move-out-cleaning": {
    eyebrow: "Residential · One-time",
    heroTitle: "Move-in and move-out cleaning, handover ready.",
    heroIntro:
      "An empty-home clean for tenants, owners and property managers, with a photo report you can share with your landlord or buyer.",
    cardDescription: "Empty-home clean for tenants, owners and property managers.",
    typicalHoursMin: 4,
    typicalHoursMax: 7,
    ctaTitle: "Book your move-out clean before the keys change hands.",
    ctaText: "Choose your date and we'll send the photo report when we're done.",
    seoTitle: "Move-In & Move-Out Cleaning in Sudbury & Area",
    seoDescription:
      "Empty-home cleaning for tenants, owners and property managers, with a shareable photo report.",
  },
  "airbnb-turnover-cleaning": {
    eyebrow: "Residential · Short-term rentals",
    heroTitle: "Airbnb turnovers between every guest.",
    heroIntro:
      "Fast, consistent resets with linen changes and a checklist your next guest will notice.",
    cardDescription: "Turnovers between guests, with linen and restock checklists.",
    typicalHoursMin: 1,
    typicalHoursMax: 3,
    ctaTitle: "Line up your next turnover in a minute.",
    ctaText: "Set a weekly plan and we'll keep the calendar.",
    seoTitle: "Airbnb Turnover Cleaning in Sudbury & Area",
    seoDescription:
      "Short-term rental turnover cleaning with linen changes and restock checklists.",
  },
  "post-construction-cleaning": {
    eyebrow: "Residential · Renovations",
    heroTitle: "Post-construction cleaning that clears the dust for good.",
    heroIntro:
      "Fine-dust removal, surface wipe-downs and floor detailing after renovations, by a certified team.",
    cardDescription: "Dust and debris removal after renovations.",
    typicalHoursMin: 6,
    typicalHoursMax: 10,
    ctaTitle: "Tell us about your renovation.",
    ctaText: "We'll confirm scope and send a quote the same day.",
    seoTitle: "Post-Construction Cleaning in Sudbury & Area",
    seoDescription: "After-renovation dust and debris cleaning by a certified team.",
  },
  "office-cleaning": {
    eyebrow: "Commercial · Recurring",
    heroTitle: "After-hours office cleaning, on your schedule.",
    heroIntro:
      "Workspaces, kitchens and washrooms cleaned while your team is away, with supervisor inspections and one monthly invoice.",
    cardDescription: "After-hours cleaning for workspaces, kitchens and washrooms.",
    typicalHoursMin: 2,
    typicalHoursMax: 4,
    ctaTitle: "Get an office cleaning quote today.",
    ctaText: "We'll book a short walkthrough and send a fixed monthly price.",
    seoTitle: "Office Cleaning Services in Sudbury & Area",
    seoDescription:
      "After-hours office cleaning with supervisor inspections and one monthly invoice.",
  },
  "commercial-cleaning": {
    eyebrow: "Commercial · Contracts",
    heroTitle: "Commercial cleaning for clinics, retail and common areas.",
    heroIntro:
      "Recurring contracts with checklists built around your space, inspections, and a team that knows your site.",
    cardDescription: "Retail, clinics and common areas on a recurring contract.",
    typicalHoursMin: 2,
    typicalHoursMax: 6,
    ctaTitle: "Request a commercial cleaning quote.",
    ctaText: "Tell us about your space and hours; we'll respond within one business day.",
    seoTitle: "Commercial Cleaning in Sudbury & Area",
    seoDescription: "Recurring commercial cleaning for clinics, retail and common areas.",
  },
};

const SERVICE_FAQS: Record<string, [string, string][]> = {
  "regular-cleaning": [
    [
      "Will I get the same cleaners each time?",
      "We assign a small team to your home and keep it consistent wherever we can. You can mark preferred cleaners in your account.",
    ],
    [
      "Can I skip a visit?",
      "Yes. Skip or reschedule a single visit from your account, free of charge up to 48 hours before.",
    ],
  ],
  "deep-cleaning": [
    [
      "How is a deep clean different from a regular clean?",
      "A deep clean adds detail work such as baseboards, grout, vents, window sills and built-up grime. See the comparison table on this page.",
    ],
    [
      "Should my first visit be a deep clean?",
      "If your home hasn't been professionally cleaned in a while, a first deep clean makes regular visits faster and more effective.",
    ],
    [
      "Are inside the oven and fridge included?",
      "They're optional add-ons so you only pay for what you need.",
    ],
  ],
  "move-in-move-out-cleaning": [
    [
      "Does the home need to be empty?",
      "Yes, it works best when furniture and belongings are out, so we can reach every surface.",
    ],
    [
      "Will I get proof for my landlord?",
      "Every move-out clean ends with a photo report you can forward.",
    ],
  ],
  "airbnb-turnover-cleaning": [
    [
      "Do you change linens?",
      "Yes. Add laundry to have linens washed and beds made for the next guest.",
    ],
  ],
  "office-cleaning": [
    [
      "Do you clean after hours?",
      "Yes. Most office cleans happen in the evening so your team isn't disturbed.",
    ],
  ],
};

const CITY_INTROS: Record<string, string> = {
  sudbury:
    "From New Sudbury bungalows to South End family homes and downtown condos, our Sudbury teams are split into north and central zones so your cleaners spend time in your home, not on the Kingsway.",
  "valley-east":
    "Our Valley East team covers Hanmer, Val Caron, Val Thérèse, Blezard Valley and Capreol, with regular upkeep and move-out cleans for growing households north of the city.",
  lively:
    "In Lively, Naughton, Whitefish and Copper Cliff we clean family homes and cottages-turned-year-round, with deep-clean teams for larger houses and spring and fall resets.",
  chelmsford:
    "Chelmsford, Azilda, Dowling and Onaping homes get a dedicated team that knows the area, plus arrival windows planned around the drive in from town.",
  garson:
    "Garson, Falconbridge, Coniston and Skead clients use us for bi-weekly cleans, move-in cleans and after-hours office and clinic work in Nickel Centre.",
};

export async function seedContent(db: PrismaClient, services: Record<string, string>) {
  for (const [slug, data] of Object.entries(SERVICE_COPY))
    await db.service.update({ where: { slug }, data });

  let order = 100;
  for (const [slug, faqs] of Object.entries(SERVICE_FAQS)) {
    await db.faq.createMany({
      data: faqs.map(([question, answer]) => ({
        question,
        answer,
        category: "Services",
        serviceId: services[slug],
        sortOrder: order++,
      })),
    });
  }

  for (const [slug, intro] of Object.entries(CITY_INTROS))
    await db.city.update({ where: { slug }, data: { intro } });

  await db.cmsPage.create({
    data: {
      slug: "home",
      title: "Home",
      status: "PUBLISHED",
      publishedAt: new Date(),
      blocks: HOME_DEFAULTS as Prisma.InputJsonValue,
      seoTitle: "House & Office Cleaning in Sudbury & Area | Veraset",
      seoDescription:
        "Regular, deep and office cleaning by vetted, insured local cleaners across Sudbury and surrounding communities. See your price instantly and book online.",
    },
  });
  for (const p of PAGES) {
    await db.cmsPage.create({
      data: {
        slug: p.slug,
        title: p.title,
        status: "PUBLISHED",
        publishedAt: new Date(),
        blocks: p.blocks as Prisma.InputJsonValue,
        seoTitle: p.seoTitle,
        seoDescription: p.seoDescription,
      },
    });
  }

  await db.setting.createMany({
    data: [
      {
        key: "marketing.placeholders",
        value: PLACEHOLDER_DEFAULTS,
        description: "Text shown where real prices, ratings or reviews don't exist yet",
      },
      {
        key: "pricing.published",
        value: { published: false },
        description:
          "Show live prices on the website (off until the owner approves the price list)",
      },
      {
        key: "notifications.officeEmail",
        value: { email: "verasetcleaningservices@gmail.com" },
        description: "Where website leads and applications are emailed",
      },
    ],
  });
}
