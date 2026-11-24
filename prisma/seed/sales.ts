/** 10 leads across the pipeline (with activity, tasks, a quote), promos, a gift card, referrals. */
import type { LeadSource, LeadStatus, PrismaClient } from "@prisma/client";

import { dbDate, int, phone, shiftDay, torontoToday } from "./util";

const LEADS: {
  first: string;
  last: string;
  status: LeadStatus;
  source: LeadSource;
  service: string;
  postal: string;
  company?: string;
  lost?: string;
  utm?: string;
}[] = [
  {
    first: "Hannah",
    last: "Brooks",
    status: "NEW",
    source: "WEBSITE_FORM",
    service: "deep-cleaning",
    postal: "P3A 2B7",
    utm: "google-ads",
  },
  {
    first: "Victor",
    last: "Moreau",
    status: "NEW",
    source: "BOOKING_ABANDONED",
    service: "regular-cleaning",
    postal: "P3N 1K2",
  },
  {
    first: "Amira",
    last: "Saleh",
    status: "CONTACTED",
    source: "PHONE",
    service: "move-in-move-out-cleaning",
    postal: "P3Y 1C9",
  },
  {
    first: "Tom",
    last: "Fraser",
    status: "CONTACTED",
    source: "GOOGLE_LSA",
    service: "regular-cleaning",
    postal: "P3C 1L5",
  },
  {
    first: "Nina",
    last: "Kowalski",
    status: "WALKTHROUGH_BOOKED",
    source: "WEBSITE_FORM",
    service: "office-cleaning",
    postal: "P3E 2T6",
    company: "Kowalski & Partners Law",
  },
  {
    first: "Raj",
    last: "Malhotra",
    status: "QUOTE_SENT",
    source: "REFERRAL",
    service: "commercial-cleaning",
    postal: "P3L 1H1",
    company: "Greenfield Pediatrics",
  },
  {
    first: "Claire",
    last: "Dubois",
    status: "QUOTE_SENT",
    source: "CHAT",
    service: "post-construction-cleaning",
    postal: "P3B 1Z9",
  },
  {
    first: "Ben",
    last: "Ochoa",
    status: "WON",
    source: "FACEBOOK",
    service: "regular-cleaning",
    postal: "P3P 1R2",
  },
  {
    first: "Ivy",
    last: "Tan",
    status: "LOST",
    source: "WEBSITE_FORM",
    service: "deep-cleaning",
    postal: "P0M 1L0",
    lost: "Price too high",
  },
  {
    first: "Marcus",
    last: "Hall",
    status: "NEW",
    source: "WAITLIST",
    service: "regular-cleaning",
    postal: "K2P 1L4",
    lost: undefined,
  },
];

export async function seedSales(
  db: PrismaClient,
  ctx: { officeUserId: string; services: Record<string, string>; anyClientId: string },
) {
  const today = torontoToday();

  const welcome = await db.promo.create({
    data: {
      code: "WELCOME20",
      description: "20% off your first clean",
      type: "PERCENT",
      amount: 2000,
      firstCleanOnly: true,
      perClientLimit: 1,
      expiresAt: new Date(`${shiftDay(today, 90)}T04:59:59Z`),
    },
  });
  await db.promo.create({
    data: {
      code: "SPRING25",
      description: "$25 off a deep clean",
      type: "FIXED",
      amount: 2500,
      maxRedemptions: 200,
      minSubtotalCents: 20000,
      startsAt: new Date(`${shiftDay(today, 100)}T05:00:00Z`),
      active: true,
    },
  });

  await seedQuoteTemplates(db);
  const STREETS = [
    "14 Moonlight Ave",
    "88 Dominion Dr",
    "305 Anderson Dr",
    "42 Ste. Anne Rd",
    "120 Elm St, Suite 400",
    "1349 Lasalle Blvd, Unit 110",
    "2 Bancroft Dr",
    "61 Municipal Rd",
    "19 Errington Ave",
    "9 Elgin St",
  ];
  const CITIES: Record<string, string> = {
    P3A: "Sudbury",
    P3B: "Sudbury",
    P3C: "Sudbury",
    P3E: "Sudbury",
    P3G: "Sudbury",
    P3N: "Val Caron",
    P3P: "Hanmer",
    P3Y: "Lively",
    P3L: "Garson",
    P0M: "Chelmsford",
    K2P: "Ottawa",
  };
  for (const [i, l] of LEADS.entries()) {
    const created = new Date(
      `${shiftDay(today, -int(0, 25))}T${String(13 + (i % 8)).padStart(2, "0")}:15:00Z`,
    );
    const lead = await db.lead.create({
      data: {
        status: l.status,
        source: l.source,
        firstName: l.first,
        lastName: l.last,
        email: `${l.first}.${l.last}@example.com`.toLowerCase(),
        phone: phone(),
        companyName: l.company,
        propertyType: l.company ? (l.service === "office-cleaning" ? "OFFICE" : "CLINIC") : "HOUSE",
        serviceId: ctx.services[l.service],
        frequency: l.company
          ? "WEEKLY"
          : l.service === "regular-cleaning"
            ? "BIWEEKLY"
            : "ONE_TIME",
        postalCode: l.postal,
        addressLine1: l.status === "NEW" && l.source !== "WEBSITE_FORM" ? null : STREETS[i],
        city:
          l.status === "NEW" && l.source !== "WEBSITE_FORM"
            ? null
            : (CITIES[l.postal.slice(0, 3)] ?? "Sudbury"),
        estimatedValueCents: l.company
          ? 165_000
          : l.service === "regular-cleaning"
            ? 16_500
            : l.service === "deep-cleaning"
              ? 38_000
              : 52_000,
        firstRespondedAt: l.status === "NEW" ? null : new Date(created.getTime() + 2 * 3_600_000),
        sqft: l.company ? int(1500, 5000) : int(900, 2600),
        bedrooms: l.company ? null : int(2, 4),
        bathrooms: l.company ? null : int(1, 3),
        washrooms: l.company ? int(2, 4) : null,
        hoursOfAccess: l.company ? "After 6 pm weekdays" : null,
        preferredDate: dbDate(shiftDay(today, int(3, 20))),
        message:
          l.source === "WAITLIST"
            ? "Outside service area (Ottawa) — joined the waitlist."
            : "Looking for a reliable team, flexible on timing.",
        consentToContact: true,
        utmSource: l.utm ? "google" : null,
        utmMedium: l.utm ? "cpc" : null,
        utmCampaign: l.utm ?? null,
        landingPage: l.source === "WEBSITE_FORM" ? `/cleaning-services/${l.service}` : null,
        ownerId: l.status === "NEW" ? null : ctx.officeUserId,
        slaDueAt: new Date(created.getTime() + 4 * 3_600_000),
        lostReason: l.lost ?? null,
        clientId: l.status === "WON" ? ctx.anyClientId : null,
        convertedAt: l.status === "WON" ? new Date() : null,
        createdAt: created,
        activities: {
          create: [
            {
              type: "NOTE",
              body: `Lead created from ${l.source.toLowerCase().replace(/_/g, " ")}`,
              occurredAt: created,
            },
            ...(l.status !== "NEW"
              ? [
                  {
                    type: "CALL" as const,
                    body: "Called, discussed scope and timing.",
                    actorId: ctx.officeUserId,
                    occurredAt: new Date(created.getTime() + 2 * 3_600_000),
                  },
                ]
              : []),
            ...(l.status === "WALKTHROUGH_BOOKED"
              ? [
                  {
                    type: "MEETING" as const,
                    body: "Site walkthrough booked",
                    actorId: ctx.officeUserId,
                  },
                ]
              : []),
            ...(l.status === "LOST"
              ? [
                  {
                    type: "STATUS_CHANGE" as const,
                    body: "Marked lost: price too high",
                    actorId: ctx.officeUserId,
                  },
                ]
              : []),
          ],
        },
        tasks: ["NEW", "CONTACTED", "QUOTE_SENT"].includes(l.status)
          ? {
              create: {
                title: l.status === "QUOTE_SENT" ? "Follow up on quote" : "Call back",
                assigneeId: ctx.officeUserId,
                dueAt: new Date(created.getTime() + 26 * 3_600_000),
              },
            }
          : undefined,
      },
    });

    if (l.status === "QUOTE_SENT" && l.company) {
      const weekly = 3 * 2 * 5500; // 3 h × 2 cleaners × $55/h
      await db.quote.create({
        data: {
          number: "Q-2026-0001",
          status: "SENT",
          leadId: lead.id,
          title: `${l.company} — weekly after-hours cleaning`,
          frequency: "WEEKLY",
          subtotalCents: weekly + 4000,
          taxCents: Math.round(((weekly + 4000) * 1300) / 10000),
          totalCents: weekly + 4000 + Math.round(((weekly + 4000) * 1300) / 10000),
          expiresAt: new Date(`${shiftDay(today, 12)}T04:59:59Z`),
          sentAt: new Date(),
          lines: {
            create: [
              {
                serviceId: ctx.services["commercial-cleaning"],
                description: "Weekly clean: reception, 4 exam rooms, 3 washrooms, staff kitchen",
                unitPriceCents: weekly,
                totalCents: weekly,
                sortOrder: 0,
              },
              {
                description: "Monthly: interior glass partitions",
                unitPriceCents: 4000,
                totalCents: 4000,
                sortOrder: 1,
              },
              {
                description: "Optional: quarterly floor scrub & wax",
                unitPriceCents: 25000,
                totalCents: 25000,
                isOptional: true,
                isSelected: false,
                sortOrder: 2,
              },
            ],
          },
        },
      });
    }
  }

  await db.giftCard.create({
    data: {
      code: "GIFT-7Q4M-2KXP",
      initialCents: 15000,
      balanceCents: 15000,
      recipientName: "[Recipient]",
      recipientEmail: "gift.recipient@example.com",
      message: "Enjoy a spotless home!",
      purchaserClientId: ctx.anyClientId,
      expiresAt: new Date(`${shiftDay(today, 365)}T04:59:59Z`),
    },
  });

  return { promoId: welcome.id };
}

export async function seedReferrals(db: PrismaClient, clientIds: string[]) {
  await db.referral.createMany({
    data: [
      {
        code: "PRIYA-25",
        referrerClientId: clientIds[0]!,
        referredClientId: clientIds[12]!,
        status: "REWARDED",
        rewardCents: 2500,
        qualifiedAt: new Date(),
        rewardedAt: new Date(),
      },
      {
        code: "DANIEL-25",
        referrerClientId: clientIds[1]!,
        referredEmail: "friend.of.daniel@example.com",
        status: "PENDING",
        rewardCents: 2500,
      },
    ],
  });
  await db.client.update({ where: { id: clientIds[0]! }, data: { creditBalanceCents: 2500 } });
}

/** Quote builder starting points. Prices are pre-tax cents; services are referenced by slug. */
async function seedQuoteTemplates(db: PrismaClient) {
  const terms =
    "Prices are per visit and exclude HST. Visits are scheduled in 2-hour arrival windows. Changes within 48 hours of a visit may carry a fee. Either party may end a recurring plan with 14 days' notice.";
  await db.quoteTemplate.createMany({
    data: [
      {
        name: "Office — weekly after-hours",
        title: "weekly after-hours office cleaning",
        frequency: "WEEKLY",
        notes:
          "After-hours clean of all work areas, kitchen and washrooms. Supplies and equipment included.",
        terms,
        lines: [
          {
            serviceSlug: "office-cleaning",
            description: "Weekly office clean (crew of 2, ~3 h)",
            quantity: 1,
            unitPriceCents: 33000,
          },
          {
            room: "Kitchen",
            description: "Fridge wipe-out and dishwasher run",
            quantity: 1,
            unitPriceCents: 2500,
          },
          {
            description: "Interior glass partitions (monthly)",
            quantity: 1,
            unitPriceCents: 4000,
            isOptional: true,
          },
          {
            description: "Quarterly floor scrub and wax",
            quantity: 1,
            unitPriceCents: 25000,
            isOptional: true,
          },
        ],
      },
      {
        name: "Clinic — sanitation plan",
        title: "clinic cleaning and sanitation",
        frequency: "WEEKLY",
        notes:
          "Hospital-grade disinfection of exam rooms, washrooms and waiting areas. Sharps and biohazard waste are not handled.",
        terms,
        lines: [
          {
            serviceSlug: "commercial-cleaning",
            description: "Clinic clean (crew of 2, ~3.5 h)",
            quantity: 1,
            unitPriceCents: 38500,
          },
          {
            room: "Exam rooms",
            description: "High-touch disinfection",
            quantity: 4,
            unitPriceCents: 1500,
          },
          {
            description: "Carpet extraction, waiting room (quarterly)",
            quantity: 1,
            unitPriceCents: 18000,
            isOptional: true,
          },
        ],
      },
      {
        name: "Home — deep clean",
        title: "deep clean",
        frequency: "ONE_TIME",
        notes:
          "Top-to-bottom clean including baseboards, cabinet fronts, light fixtures and inside the microwave.",
        terms,
        lines: [
          {
            serviceSlug: "deep-cleaning",
            description: "Deep clean",
            quantity: 1,
            unitPriceCents: 38000,
          },
          {
            room: "Kitchen",
            description: "Inside the oven",
            quantity: 1,
            unitPriceCents: 4500,
            isOptional: true,
          },
          {
            room: "Kitchen",
            description: "Inside the fridge",
            quantity: 1,
            unitPriceCents: 4000,
            isOptional: true,
          },
          { description: "Interior windows", quantity: 1, unitPriceCents: 6000, isOptional: true },
        ],
      },
      {
        name: "Post-construction",
        title: "post-construction clean",
        frequency: "ONE_TIME",
        notes:
          "Dust and debris removal after renovation: all surfaces, vents, fixtures, windows and floors.",
        terms,
        lines: [
          {
            serviceSlug: "post-construction-cleaning",
            description: "Post-construction clean (crew of 3)",
            quantity: 1,
            unitPriceCents: 85000,
          },
          {
            description: "Paint and adhesive spot removal",
            quantity: 1,
            unitPriceCents: 12000,
            isOptional: true,
          },
        ],
      },
    ],
  });
}
