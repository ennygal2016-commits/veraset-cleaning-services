/** 40 clients (residential, Airbnb hosts, commercial, property managers) with contacts, properties, plans, keys. */
import type { EntryMethod, Frequency, PrismaClient, PropertyType, SizeBand } from "@prisma/client";

import { encrypt } from "../../src/server/crypto";

import { SIZE_BAND_SQFT, type ServiceSlug } from "./data";
import { BUSINESSES, FIRST_NAMES, LAST_NAMES, STREETS } from "./names";
import {
  chance,
  dbDate,
  int,
  phone,
  pick,
  pickWeighted,
  postal,
  priceJob,
  shiftDay,
  torontoToday,
} from "./util";

type Zone = { id: string; code: string; city: string; fsas: readonly string[] };

export type SeedProperty = {
  id: string;
  city: string;
  type: PropertyType;
  sizeBand: SizeBand;
  bedrooms: number;
  bathrooms: number;
  hasPets: boolean;
  sqft: number;
};
export type SeedClient = { id: string; type: string; name: string; properties: SeedProperty[] };

const CITY_WEIGHTS = [
  ["sudbury", 60],
  ["valley-east", 12],
  ["lively", 10],
  ["chelmsford", 9],
  ["garson", 9],
] as const;

const ENTRY: [EntryMethod, number][] = [
  ["HOME", 40],
  ["LOCKBOX", 20],
  ["DOOR_CODE", 20],
  ["CONCIERGE", 10],
  ["KEY", 10],
];

/** Fixed demo client so the portal preview has a recognisable account. */
const PORTAL_CLIENTS = ["priya.shah", "daniel.okafor", "sofia.rossi"];

export async function seedClients(
  db: PrismaClient,
  ctx: {
    zones: Zone[];
    cities: Record<string, string>;
    roles: Record<string, string>;
    services: Record<string, string>;
    teams: Record<string, { id: string; members: string[] }>;
    staff: { id: string }[];
  },
  passwordHash: string,
) {
  const today = torontoToday();
  const clients: SeedClient[] = [];
  let keyTag = 41;

  const makeProperty = async (
    clientId: string,
    city: string,
    opts: Partial<{
      type: PropertyType;
      sqft: number;
      label: string;
      bedrooms: number;
      bathrooms: number;
      hasPets: boolean;
    }> = {},
  ) => {
    const zone = pick(ctx.zones.filter((z) => z.city === city));
    const fsa = pick(zone.fsas);
    const type: PropertyType =
      opts.type ??
      pickWeighted([
        ["CONDO", 35],
        ["HOUSE", 35],
        ["TOWNHOUSE", 15],
        ["APARTMENT", 15],
      ] as const);
    const sizeBand: SizeBand =
      opts.sqft !== undefined
        ? opts.sqft < 1000
          ? "UNDER_1000"
          : opts.sqft < 1500
            ? "SQFT_1000_1499"
            : opts.sqft < 2000
              ? "SQFT_1500_1999"
              : opts.sqft < 3000
                ? "SQFT_2000_2999"
                : "SQFT_3000_PLUS"
        : type === "HOUSE"
          ? pick(["SQFT_1500_1999", "SQFT_2000_2999", "SQFT_3000_PLUS"] as const)
          : pick(["UNDER_1000", "SQFT_1000_1499"] as const);
    const commercial = ["OFFICE", "RETAIL", "CLINIC", "COMMERCIAL"].includes(type);
    const bedrooms =
      opts.bedrooms ??
      (commercial
        ? 0
        : sizeBand === "UNDER_1000"
          ? int(1, 2)
          : sizeBand === "SQFT_1000_1499"
            ? int(2, 3)
            : int(3, 5));
    const bathrooms =
      opts.bathrooms ?? (commercial ? int(1, 4) : Math.max(1, bedrooms - int(0, 1)));
    const hasPets = opts.hasPets ?? (!commercial && chance(0.3));
    const entryMethod = commercial ? "KEY" : pickWeighted(ENTRY);
    const sqft = opts.sqft ?? SIZE_BAND_SQFT[sizeBand] + int(-80, 80);
    const unit =
      type === "CONDO" || type === "APARTMENT"
        ? `Unit ${int(2, 38)}${String(int(1, 20)).padStart(2, "0")}`
        : null;

    const p = await db.property.create({
      data: {
        clientId,
        label: opts.label ?? (commercial ? "Main location" : "Home"),
        line1: `${int(10, 2400)} ${pick(STREETS[city]!)}`,
        line2: unit,
        city: city.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        postalCode: postal(fsa),
        fsa,
        zoneId: zone.id,
        cityId: ctx.cities[city],
        type,
        sqft,
        sizeBand,
        bedrooms,
        bathrooms,
        hasPets,
        petNotes: hasPets
          ? pick(["Friendly dog", "Two cats — keep doors closed", "Dog crated during clean"])
          : null,
        parkingNotes: pick([
          "Driveway",
          "Street parking",
          "Visitor parking P1",
          "Paid lot behind building",
          null,
        ]),
        entryMethod,
        accessCodeEnc: ["LOCKBOX", "DOOR_CODE"].includes(entryMethod)
          ? encrypt(`${int(1000, 9999)}`, "Property.accessCode")
          : null,
        alarmCodeEnc: chance(0.25) ? encrypt(`${int(1000, 9999)}#`, "Property.alarmCode") : null,
        accessNotesEnc:
          entryMethod === "CONCIERGE"
            ? encrypt("Ask concierge for unit key; sign the log", "Property.accessNotes")
            : null,
        roomPreferences: chance(0.3)
          ? { kitchen: "Unscented products please", bedrooms: "Don't move items on desk" }
          : undefined,
      },
    });
    if (entryMethod === "KEY") {
      await db.keyRecord.create({
        data: {
          tag: `K-${String(keyTag++).padStart(4, "0")}`,
          clientId,
          propertyId: p.id,
          description: commercial ? "Front door key + alarm fob" : "1 house key",
          movements: {
            create: {
              type: "RECEIVED_FROM_CLIENT",
              occurredAt: new Date(`${shiftDay(today, -int(20, 200))}T15:00:00Z`),
            },
          },
        },
      });
    }
    return { id: p.id, city, type, sizeBand, bedrooms, bathrooms, hasPets, sqft };
  };

  // ─── Residential (32, including 2 Airbnb hosts) ─────────────────────────────
  for (let i = 0; i < 32; i++) {
    const first = FIRST_NAMES[i % FIRST_NAMES.length]!;
    const last = LAST_NAMES[(i * 7) % LAST_NAMES.length]!;
    const handle = i < 3 ? PORTAL_CLIENTS[i]! : `${first}.${last}${i}`.toLowerCase();
    const email = `${handle}@example.com`;
    const city = i === 0 ? "sudbury" : pickWeighted(CITY_WEIGHTS);
    const airbnb = i === 30 || i === 31;
    const client = await db.client.create({
      data: {
        type: airbnb ? "AIRBNB_HOST" : "RESIDENTIAL",
        status: i === 28 ? "PAUSED" : i === 29 ? "CHURNED" : "ACTIVE",
        displayName: `${first} ${last}`,
        email,
        phone: phone(),
        billingCity: city,
        tags: airbnb ? ["airbnb"] : i % 5 === 0 ? ["vip"] : [],
        autoPay: chance(0.6),
        stripeCustomerId: `cus_seed${String(i).padStart(4, "0")}`,
        createdAt: new Date(`${shiftDay(today, -int(40, 400))}T15:00:00Z`),
        contacts: {
          create: {
            firstName: first,
            lastName: last,
            email,
            phone: phone(),
            isPrimary: true,
            isBilling: true,
          },
        },
      },
      include: { contacts: true },
    });
    const props = [
      await makeProperty(
        client.id,
        city,
        i === 0
          ? { type: "CONDO", sqft: 880, label: "Home", bedrooms: 2, bathrooms: 1, hasPets: false }
          : {},
      ),
    ];
    if (airbnb || i === 7)
      props.push(
        await makeProperty(client.id, city, {
          type: "CONDO",
          label: airbnb ? "Rental unit 2" : "Cottage condo",
        }),
      );

    // Portal login for the first three (CLIENT role)
    if (i < 3) {
      const u = await db.user.create({
        data: {
          email,
          name: `${first} ${last}`,
          passwordHash,
          emailVerified: new Date(),
          roles: { create: { roleId: ctx.roles.CLIENT! } },
        },
      });
      await db.contact.update({ where: { id: client.contacts[0]!.id }, data: { userId: u.id } });
    }
    await db.consentRecord.create({
      data: {
        type: "MARKETING_EMAIL",
        action: chance(0.7) ? "GRANTED" : "WITHDRAWN",
        clientId: client.id,
        email,
        source: "booking-wizard",
        wording: "Send me tips and offers by email. I can unsubscribe anytime.",
      },
    });
    clients.push({ id: client.id, type: client.type, name: client.displayName, properties: props });
  }

  // ─── Commercial (6) + property managers (2) ─────────────────────────────────
  for (const [i, b] of BUSINESSES.entries()) {
    const city = [
      "sudbury",
      "sudbury",
      "valley-east",
      "lively",
      "sudbury",
      "garson",
      "sudbury",
      "chelmsford",
    ][i]!;
    const first = FIRST_NAMES[(i * 3 + 5) % FIRST_NAMES.length]!;
    const last = LAST_NAMES[(i * 5 + 3) % LAST_NAMES.length]!;
    const domain = b.name
      .toLowerCase()
      .replace(/[^a-z]+/g, "")
      .slice(0, 16);
    const client = await db.client.create({
      data: {
        type: b.type,
        status: "ACTIVE",
        displayName: b.name,
        companyName: b.name,
        email: `accounts@${domain}.example.com`,
        phone: phone(),
        billingCity: city,
        consolidatedBilling: b.type === "COMMERCIAL",
        paymentTermsDays: 15,
        tags: ["commercial"],
        contacts: {
          create: [
            {
              firstName: first,
              lastName: last,
              title: "Office manager",
              email: `${first.toLowerCase()}@${domain}.example.com`,
              phone: phone(),
              isPrimary: true,
            },
            {
              firstName: "Accounts",
              lastName: "Payable",
              email: `accounts@${domain}.example.com`,
              isBilling: true,
              notifySms: false,
            },
          ],
        },
      },
      include: { contacts: true },
    });
    const props: SeedProperty[] = [];
    // The first commercial client gets two locations so the portal location switcher can be tried.
    const count = b.type === "PROPERTY_MANAGER" ? 3 : i === 0 ? 2 : 1;
    for (let k = 0; k < count; k++) {
      props.push(
        await makeProperty(client.id, city, {
          type: b.propertyType,
          sqft: b.sqft + k * 60,
          label:
            count > 1
              ? i === 0
                ? ["Main clinic", "Second location"][k]!
                : `Unit ${k + 1}`
              : "Main location",
        }),
      );
    }
    // A commercial site contact with portal access limited to one location (CLIENT_CONTACT),
    // and a full-access owner login (accounts@) for quotes, billing and the location switcher.
    if (i === 0) {
      const owner = await db.user.create({
        data: {
          email: `accounts@${domain}.example.com`,
          name: `${b.name} accounts`,
          passwordHash,
          emailVerified: new Date(),
          roles: { create: { roleId: ctx.roles.CLIENT! } },
        },
      });
      await db.contact.update({
        where: { id: client.contacts.find((c) => c.isBilling)!.id },
        data: { userId: owner.id },
      });
      const u = await db.user.create({
        data: {
          email: `site.manager@${domain}.example.com`,
          name: `${first} ${last}`,
          passwordHash,
          emailVerified: new Date(),
          roles: { create: { roleId: ctx.roles.CLIENT_CONTACT! } },
        },
      });
      await db.contact.update({
        where: { id: client.contacts[0]!.id },
        data: { userId: u.id, properties: { connect: { id: props[0]!.id } } },
      });
      // A quote waiting for the commercial client's e-signature in the portal
      const sub = 4 * 2 * 5500 + 12000;
      const tax = Math.round((sub * 1300) / 10000);
      await db.quote.create({
        data: {
          number: "Q-2026-0002",
          status: "SENT",
          clientId: client.id,
          propertyId: props[0]!.id,
          title: `${client.displayName} — quarterly floor care`,
          frequency: "MONTHLY",
          notes: "Strip, refinish and buff all hard floors once a quarter, after hours.",
          terms: "Prices exclude HST. 30 days' notice to cancel. Work is scheduled after 6 pm.",
          subtotalCents: sub,
          taxCents: tax,
          totalCents: sub + tax,
          sentAt: new Date(),
          expiresAt: new Date(Date.now() + 21 * 86_400_000),
          lines: {
            create: [
              {
                serviceId: ctx.services["commercial-cleaning"],
                description: "Floor strip and refinish (4 h, crew of 2)",
                quantity: 1,
                unitPriceCents: 4 * 2 * 5500,
                totalCents: 4 * 2 * 5500,
                sortOrder: 0,
              },
              {
                description: "Materials (stripper, finish, pads)",
                quantity: 1,
                unitPriceCents: 12000,
                totalCents: 12000,
                sortOrder: 1,
              },
            ],
          },
        },
      });
    }
    clients.push({ id: client.id, type: client.type, name: client.displayName, properties: props });
  }

  // Preferred / blocked cleaners
  await db.cleanerPreference.createMany({
    data: [
      {
        clientId: clients[0]!.id,
        staffId: ctx.staff[0]!.id,
        kind: "PREFERRED",
        reason: "Asked for Maria every visit",
      },
      {
        clientId: clients[4]!.id,
        staffId: ctx.staff[5]!.id,
        kind: "BLOCKED",
        reason: "Allergic to products used last time",
      },
    ],
  });

  const plans = await seedPlans(db, clients, ctx, today);
  return { clients, plans };
}

/** Six recurring plans. Plan 1 mirrors the portal design: bi-weekly Thursday 9:00–11:00, 2 bed / 1 bath + oven. */
async function seedPlans(
  db: PrismaClient,
  clients: SeedClient[],
  ctx: { services: Record<string, string>; teams: Record<string, { id: string }> },
  today: string,
) {
  const defs: {
    client: number;
    frequency: Frequency;
    rrule: string;
    minute: number;
    team: string;
    addOns: string[];
    service: ServiceSlug;
  }[] = [
    {
      client: 0,
      frequency: "BIWEEKLY",
      rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH",
      minute: 540,
      team: "Team A",
      addOns: ["inside-oven"],
      service: "regular-cleaning",
    },
    {
      client: 1,
      frequency: "WEEKLY",
      rrule: "FREQ=WEEKLY;BYDAY=TU",
      minute: 480,
      team: "Team B",
      addOns: [],
      service: "regular-cleaning",
    },
    {
      client: 2,
      frequency: "BIWEEKLY",
      rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO",
      minute: 600,
      team: "Team A",
      addOns: ["inside-fridge"],
      service: "regular-cleaning",
    },
    {
      client: 5,
      frequency: "EVERY_4_WEEKS",
      rrule: "FREQ=WEEKLY;INTERVAL=4;BYDAY=WE",
      minute: 720,
      team: "Team B",
      addOns: ["baseboards"],
      service: "regular-cleaning",
    },
    {
      client: 9,
      frequency: "MONTHLY",
      rrule: "FREQ=MONTHLY;BYDAY=1FR",
      minute: 540,
      team: "Team C",
      addOns: [],
      service: "regular-cleaning",
    },
    {
      client: 30,
      frequency: "WEEKLY",
      rrule: "FREQ=WEEKLY;BYDAY=SA",
      minute: 660,
      team: "Team C",
      addOns: ["laundry"],
      service: "airbnb-turnover-cleaning",
    },
  ];
  const plans = [];
  for (const d of defs) {
    const c = clients[d.client]!;
    const p = c.properties[0]!;
    const price = priceJob({
      service: d.service,
      sizeBand: p.sizeBand,
      bedrooms: p.bedrooms,
      bathrooms: p.bathrooms,
      addOnSlugs: d.addOns,
      frequency: d.frequency,
      hasPets: p.hasPets,
    });
    const plan = await db.recurringPlan.create({
      data: {
        clientId: c.id,
        propertyId: p.id,
        serviceId: ctx.services[d.service]!,
        frequency: d.frequency,
        rrule: d.rrule,
        startDate: dbDate(shiftDay(today, -60)),
        windowStartMinute: d.minute,
        priceCents: price.totalCents,
        pricingSnapshot: {
          ...price.snapshot,
          totals: {
            subtotalCents: price.subtotalCents,
            discountCents: price.discountCents,
            taxCents: price.taxCents,
            totalCents: price.totalCents,
          },
        },
        defaultTeamId: ctx.teams[d.team]!.id,
        generatedThrough: dbDate(shiftDay(today, 28)),
      },
    });
    plans.push({ ...d, id: plan.id, clientId: c.id, property: p, price });
  }
  return plans;
}
