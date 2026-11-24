/** Reference data: RBAC, geography, catalogue, versioned pricing, checklists, settings, holidays, templates. */
import type { PrismaClient, PricingRuleType, AmountType, SizeBand } from "@prisma/client";

import { EVENT_BY_KEY, EVENTS } from "../../src/lib/notify-events";
import { PERMISSIONS, ROLE_PERMISSIONS, SYSTEM_ROLES } from "../../src/server/auth/permissions";
import {
  ADD_ONS,
  CITIES,
  DEEP_CHECKLIST,
  FREQUENCY_DISCOUNT_BPS,
  PRICING,
  REGULAR_CHECKLIST,
  SERVICES,
  ZONES,
  type ServiceSlug,
} from "./data";

export async function seedReference(db: PrismaClient) {
  // ─── RBAC ───────────────────────────────────────────────────────────────────
  await db.permission.createMany({
    data: PERMISSIONS.map((p) => {
      const [module, ...rest] = p.key.split(".");
      return {
        key: p.key,
        module: module!,
        action: rest.join("."),
        description: p.description,
        sensitive: "sensitive" in p ? p.sensitive : false,
      };
    }),
  });
  const perms = new Map((await db.permission.findMany()).map((p) => [p.key, p.id]));
  const roles: Record<string, string> = {};
  for (const [key, def] of Object.entries(SYSTEM_ROLES)) {
    const role = await db.role.create({
      data: {
        key,
        name: def.name,
        description: def.description,
        isSystem: true,
        requires2fa: def.requires2fa,
      },
    });
    roles[key] = role.id;
    await db.rolePermission.createMany({
      data: ROLE_PERMISSIONS[key as keyof typeof SYSTEM_ROLES].map((k) => ({
        roleId: role.id,
        permissionId: perms.get(k)!,
      })),
    });
  }

  // ─── Geography ──────────────────────────────────────────────────────────────
  const cities: Record<string, string> = {};
  for (const [i, c] of CITIES.entries()) {
    const city = await db.city.create({
      data: {
        slug: c.slug,
        name: c.name,
        latitude: c.lat,
        longitude: c.lng,
        neighbourhoods: [...c.neighbourhoods],
        headline: `Cleaning Services in ${c.name}`,
        intro: `[Placeholder] Vetted, insured cleaners serving ${c.neighbourhoods.slice(0, 3).join(", ")} and the rest of ${c.name}.`,
        seoTitle: `House & Office Cleaning in ${c.name} | Veraset`,
        seoDescription: `[Placeholder] Instant prices and online booking for home and office cleaning in ${c.name}.`,
        sortOrder: i,
      },
    });
    cities[c.slug] = city.id;
  }
  const zones: { id: string; code: string; city: string; fsas: readonly string[] }[] = [];
  for (const z of ZONES) {
    const zone = await db.serviceZone.create({
      data: {
        cityId: cities[z.city]!,
        code: z.code,
        name: z.name,
        fsaPrefixes: [...z.fsas],
        color: z.color,
        capacityPerSlot: z.city === "sudbury" ? 4 : 2,
      },
    });
    zones.push({ id: zone.id, code: z.code, city: z.city, fsas: z.fsas });
  }

  // ─── Checklists ─────────────────────────────────────────────────────────────
  const checklist = async (name: string, rooms: Record<string, string[]>) =>
    db.checklistTemplate.create({
      data: {
        name,
        items: {
          create: Object.entries(rooms).flatMap(([room, labels], r) =>
            labels.map((label, i) => ({
              room,
              label,
              sortOrder: r * 100 + i,
              requiresPhoto: i === 0 && room !== "Throughout",
            })),
          ),
        },
      },
      include: { items: true },
    });
  const regularChecklist = await checklist("Regular clean", REGULAR_CHECKLIST);
  const deepChecklist = await checklist("Deep clean", DEEP_CHECKLIST);

  // ─── Services & add-ons ─────────────────────────────────────────────────────
  await db.addOn.createMany({ data: ADD_ONS.map((a, i) => ({ ...a, sortOrder: i })) });
  const addOns = new Map((await db.addOn.findMany()).map((a) => [a.slug, a]));
  const services: Record<string, string> = {};
  for (const [i, s] of SERVICES.entries()) {
    const deepLike = [
      "deep-cleaning",
      "move-in-move-out-cleaning",
      "post-construction-cleaning",
    ].includes(s.slug);
    const svc = await db.service.create({
      data: {
        slug: s.slug,
        name: s.name,
        shortDescription: s.short,
        category: s.category,
        pricingModel: s.model,
        bookableOnline: s.online,
        defaultTeamSize: s.team,
        requiredSkill: "skill" in s ? s.skill : null,
        sortOrder: i,
        checklistTemplateId:
          s.category === "COMMERCIAL" ? null : deepLike ? deepChecklist.id : regularChecklist.id,
        addOns:
          s.category === "RESIDENTIAL"
            ? { connect: [...addOns.values()].map((a) => ({ id: a.id })) }
            : undefined,
      },
    });
    services[s.slug] = svc.id;
  }
  await db.checklistTemplate.update({
    where: { id: regularChecklist.id },
    data: { serviceId: services["regular-cleaning"] },
  });
  await db.checklistTemplate.update({
    where: { id: deepChecklist.id },
    data: { serviceId: services["deep-cleaning"] },
  });

  await seedPricing(db, services);

  // ─── Settings, holidays, templates, FAQs ────────────────────────────────────
  await db.setting.createMany({
    data: SETTINGS.map(([key, value, description]) => ({ key, value, description })),
  });
  await db.holiday.createMany({
    data: HOLIDAYS.map(([date, name]) => ({ date: new Date(`${date}T00:00:00Z`), name })),
  });
  // CRM composer templates (lead.*) from the list below; notification-event templates come from the
  // engine registry (src/lib/notify-events.ts) so the seed, the engine and the editor never disagree.
  await db.messageTemplate.createMany({
    data: [
      ...TEMPLATES.filter(([key]) => !EVENT_BY_KEY.has(key)).map(
        ([key, channel, name, subject, body]) => ({ key, channel, name, subject, body }),
      ),
      ...EVENTS.flatMap((e) =>
        Object.entries(e.channels).map(([channel, t]) => ({
          key: e.key,
          channel: (channel === "PUSH" ? "PUSH" : channel) as "EMAIL" | "SMS" | "PUSH",
          name: e.label,
          subject: t.subject ?? null,
          body: t.body,
        })),
      ),
    ],
  });
  await db.faq.createMany({
    data: FAQS.map(([category, question, answer], i) => ({
      category,
      question,
      answer,
      featured: i < 5,
      sortOrder: i,
    })),
  });

  return {
    roles,
    cities,
    zones,
    services,
    addOns,
    checklists: { regular: regularChecklist, deep: deepChecklist },
  };
}

/** One rule per number, each with version 1 valid from launch. Mirrors util.priceJob. */
async function seedPricing(db: PrismaClient, services: Record<string, string>) {
  const validFrom = new Date("2026-01-01T05:00:00Z");
  const rule = (
    key: string,
    name: string,
    type: PricingRuleType,
    amountType: AmountType,
    amount: number,
    conditions: object = {},
    serviceId?: string,
  ) =>
    db.pricingRule.create({
      data: {
        key,
        name,
        type,
        serviceId,
        versions: { create: { version: 1, amountType, amount, conditions, validFrom } },
      },
    });

  for (const [slug, p] of Object.entries(PRICING) as [
    ServiceSlug,
    (typeof PRICING)[ServiceSlug],
  ][]) {
    const sid = services[slug]!;
    for (const [band, cents] of Object.entries(p.base) as [SizeBand, number][]) {
      await rule(
        `${slug}.base.${band.toLowerCase()}`,
        `${slug} base — ${band}`,
        "BASE_PRICE",
        "FIXED_CENTS",
        cents,
        { sizeBand: band },
        sid,
      );
      await rule(
        `${slug}.minutes.${band.toLowerCase()}`,
        `${slug} labour — ${band}`,
        "LABOUR_MINUTES",
        "MINUTES",
        p.minutes.base[band],
        { sizeBand: band },
        sid,
      );
    }
    await rule(
      `${slug}.per_bedroom`,
      `${slug} per bedroom`,
      "PER_BEDROOM",
      "FIXED_CENTS",
      p.perBedroom,
      {},
      sid,
    );
    await rule(
      `${slug}.per_bathroom`,
      `${slug} per bathroom`,
      "PER_BATHROOM",
      "FIXED_CENTS",
      p.perBathroom,
      {},
      sid,
    );
    await rule(
      `${slug}.minutes.per_bedroom`,
      `${slug} labour per bedroom`,
      "LABOUR_MINUTES",
      "MINUTES",
      p.minutes.perBedroom,
      { per: "bedroom" },
      sid,
    );
    await rule(
      `${slug}.minutes.per_bathroom`,
      `${slug} labour per bathroom`,
      "LABOUR_MINUTES",
      "MINUTES",
      p.minutes.perBathroom,
      { per: "bathroom" },
      sid,
    );
  }
  for (const [freq, bps] of Object.entries(FREQUENCY_DISCOUNT_BPS)) {
    await rule(
      `discount.${freq.toLowerCase()}`,
      `${freq} discount`,
      "FREQUENCY_DISCOUNT",
      "PERCENT_BPS",
      bps!,
      { frequency: freq },
    );
  }
  await rule("surcharge.pets", "Pets in home", "PET_SURCHARGE", "FIXED_CENTS", 1500);
  await rule(
    "surcharge.dirtiness.2",
    "Dirtiness level 2",
    "DIRTINESS_SURCHARGE",
    "PERCENT_BPS",
    1500,
    { dirtiness: 2 },
  );
  await rule(
    "surcharge.dirtiness.3",
    "Dirtiness level 3",
    "DIRTINESS_SURCHARGE",
    "PERCENT_BPS",
    3000,
    { dirtiness: 3 },
  );
  await rule("surcharge.weekend", "Saturday / Sunday", "WEEKEND_SURCHARGE", "PERCENT_BPS", 1000);
  await rule("surcharge.holiday", "Statutory holiday", "HOLIDAY_SURCHARGE", "PERCENT_BPS", 2500);
  await rule("surcharge.same_day", "Same-day booking", "SAME_DAY_SURCHARGE", "FIXED_CENTS", 4000);
  await rule("surcharge.next_day", "Next-day booking", "NEXT_DAY_SURCHARGE", "FIXED_CENTS", 2000);
  await rule("minimum.price", "Minimum job price", "MINIMUM_PRICE", "FIXED_CENTS", 12000);
  await rule("minimum.minutes", "Minimum on-site time", "MINIMUM_MINUTES", "MINUTES", 120);
}

const SETTINGS: [string, object, string][] = [
  [
    "company.profile",
    {
      name: "Veraset Cleaning Services",
      legalName: "Veraset Cleaning Services",
      phone: "+12499793031",
      email: "verasetcleaningservices@gmail.com",
      city: "Sudbury",
      province: "ON",
      postalCode: "P3B 2Z3",
      hstNumber: "[—]",
      timezone: "America/Toronto",
      currency: "CAD",
    },
    "Company profile (NAP shown on site and invoices)",
  ],
  [
    "company.hours",
    {
      mon: [480, 1140],
      tue: [480, 1140],
      wed: [480, 1140],
      thu: [480, 1140],
      fri: [480, 1140],
      sat: [480, 1140],
      sun: null,
    },
    "Business hours, minutes after midnight",
  ],
  ["tax", { name: "HST", rateBps: 1300, province: "ON" }, "Sales tax"],
  [
    "policy.cancellation",
    { windowHours: 48, feeBps: 5000, minFeeCents: 5000 },
    "Cancellation/reschedule window and fee",
  ],
  ["policy.lockout", { feeCents: 7500 }, "No-access / lockout fee"],
  ["policy.reclean", { claimWindowHours: 24, billable: false }, "Re-clean guarantee"],
  [
    "policy.deposit",
    { mode: "card_on_file", preauthCents: 5000 },
    "Deposit / card-on-file requirement",
  ],
  [
    "booking",
    { arrivalWindowMinutes: 120, generateWeeksAhead: 8, leadTimeHours: 24, lateCheckInMinutes: 15 },
    "Booking and scheduling",
  ],
  [
    "support.sla",
    {
      leadResponseBusinessHours: 4,
      ticketHours: { URGENT: 2, HIGH: 8, NORMAL: 24, LOW: 72 },
      typeHours: { DAMAGE: { NORMAL: 8, LOW: 24 }, RECLEAN: { NORMAL: 12 } },
      atRiskMinutes: 120,
    },
    "SLA targets",
  ],
  [
    "dunning",
    {
      reminderDays: [3, 7, 14],
      lateFeeBps: 0,
      lateFeeCents: 0,
      lateFeeAfterDays: 14,
      sms: true,
      retryCard: true,
    },
    "Overdue invoice reminders (days overdue), optional one-off late fee, SMS, card retry",
  ],
  [
    "billing",
    { monthlyInvoiceDay: 1, autoChargeOnIssue: true },
    "Invoicing: day commercial monthly invoices are finalised; charge auto-pay clients on issue",
  ],
  ["staff.geofence", { radiusMeters: 150 }, "Clock-in geofence radius"],
  [
    "notifications.quietHours",
    { start: "21:00", end: "08:00" },
    "No client/staff texts between these times (Toronto), except same-day job updates",
  ],
  [
    "reviews.google",
    { reviewUrl: "https://g.page/r/[your-google-place-id]/review" },
    "Google review link shown after 5-star ratings (placeholder until the Business Profile exists)",
  ],
  [
    "referrals",
    { rewardCents: 2500, refereeDiscountCents: 2500 },
    "Referral credit for both sides",
  ],
];

/** Ontario statutory holidays (ESA). Observed-day shifts are handled by the payroll service. */
const HOLIDAYS: [string, string][] = [
  ["2026-01-01", "New Year's Day"],
  ["2026-02-16", "Family Day"],
  ["2026-04-03", "Good Friday"],
  ["2026-05-18", "Victoria Day"],
  ["2026-07-01", "Canada Day"],
  ["2026-09-07", "Labour Day"],
  ["2026-10-12", "Thanksgiving"],
  ["2026-12-25", "Christmas Day"],
  ["2026-12-26", "Boxing Day"],
  ["2027-01-01", "New Year's Day"],
  ["2027-02-15", "Family Day"],
  ["2027-03-26", "Good Friday"],
  ["2027-05-24", "Victoria Day"],
  ["2027-07-01", "Canada Day"],
  ["2027-09-06", "Labour Day"],
  ["2027-10-11", "Thanksgiving"],
  ["2027-12-25", "Christmas Day"],
  ["2027-12-26", "Boxing Day"],
];

const TEMPLATES: [string, "EMAIL" | "SMS" | "PUSH", string, string | null, string][] = [
  [
    "booking.confirmed",
    "EMAIL",
    "Booking confirmed",
    "Your clean is booked for {{job.date}}",
    "Hi {{client.firstName}}, you're all set for {{job.date}}, arriving {{job.window}}.",
  ],
  [
    "booking.confirmed",
    "SMS",
    "Booking confirmed (SMS)",
    null,
    "Veraset: booked for {{job.date}}, {{job.window}}. Manage: {{portalUrl}}",
  ],
  [
    "booking.reminder_48h",
    "EMAIL",
    "Reminder 48 h",
    "See you {{job.dayName}}",
    "Reminder: your clean is on {{job.date}}, {{job.window}}. Free changes until {{cancelDeadline}}.",
  ],
  [
    "booking.reminder_24h",
    "SMS",
    "Reminder 24 h",
    null,
    "Veraset: see you tomorrow {{job.window}}. Reply HELP for help.",
  ],
  [
    "job.on_the_way",
    "SMS",
    "Cleaner on the way",
    null,
    "{{team.firstNames}} from Veraset are on the way. ETA {{eta}}.",
  ],
  [
    "job.completed",
    "EMAIL",
    "Job completed",
    "Your clean is done",
    "Your photo report and invoice are ready: {{reportUrl}}",
  ],
  [
    "job.rating_request",
    "SMS",
    "Rating request",
    null,
    "How did we do today? Rate your clean: {{ratingUrl}}",
  ],
  [
    "invoice.overdue",
    "EMAIL",
    "Invoice overdue",
    "Invoice {{invoice.number}} is overdue",
    "Your invoice of {{invoice.total}} was due {{invoice.dueDate}}. Pay online: {{payUrl}}",
  ],
  [
    "shift.changed",
    "PUSH",
    "Shift changed",
    null,
    "Your shift on {{job.date}} changed. Tap to review and acknowledge.",
  ],
  [
    "lead.first-response",
    "EMAIL",
    "Lead: first response",
    "Your {{service.name}} quote from {{company.name}}",
    "Hi {{lead.firstName}},\n\nThanks for asking about {{service.name}}. I'd love to learn a little more about your space so I can send an accurate quote. Is there a good time for a quick call today or tomorrow?\n\nIf you'd rather book online right away, you'll see your price instantly here: {{bookUrl}}\n\n{{owner.name}}\n{{company.name}} · {{company.phone}}",
  ],
  [
    "lead.first-response",
    "SMS",
    "Lead: first response",
    null,
    "Hi {{lead.firstName}}, it's {{owner.firstName}} from {{company.name}} about your cleaning request. When's a good time for a 5-minute call?",
  ],
  [
    "lead.walkthrough",
    "EMAIL",
    "Lead: offer a walkthrough",
    "A quick walkthrough for your quote",
    "Hi {{lead.firstName}},\n\nFor a space like yours we like to do a free 30–45 minute walkthrough before quoting, so the price is exact and there are no surprises. Could you share two or three times that suit you this week?\n\n{{owner.name}}\n{{company.name}} · {{company.phone}}",
  ],
  [
    "lead.quote-follow-up",
    "EMAIL",
    "Lead: quote follow-up",
    "Any questions about your quote?",
    "Hi {{lead.firstName}},\n\nJust checking in on the quote we sent. Happy to adjust the scope or frequency if anything doesn't fit, and you can accept it online whenever you're ready.\n\n{{owner.name}}\n{{company.name}} · {{company.phone}}",
  ],
  [
    "lead.quote-follow-up",
    "SMS",
    "Lead: quote follow-up",
    null,
    "Hi {{lead.firstName}}, {{owner.firstName}} from {{company.name}} here. Any questions about your quote? Happy to adjust it. Reply here or call {{company.phone}}.",
  ],
  [
    "lead.new",
    "EMAIL",
    "New lead (office)",
    "New lead: {{lead.name}}",
    "{{lead.name}} requested {{lead.service}} in {{lead.postalCode}}.",
  ],
];

const FAQS: [string, string, string][] = [
  [
    "Booking",
    "How do I get a price?",
    "Enter your postal code and home details. Your price updates as you go.",
  ],
  [
    "Booking",
    "Do I need to be home?",
    "No. Many clients give us a key, lockbox or door code, stored encrypted.",
  ],
  [
    "Pricing",
    "Are your prices final?",
    "Online prices are final for standard homes; the office confirms unusual homes after the first clean.",
  ],
  [
    "Policies",
    "What if I need to cancel?",
    "Changes are free up to 48 hours before your clean. After that a fee may apply.",
  ],
  [
    "Our cleaners",
    "Are your cleaners vetted?",
    "Every cleaner is background-checked, insured and trained before their first clean.",
  ],
  [
    "Policies",
    "What if something is missed?",
    "Tell us within 24 hours and we'll come back to re-clean it at no charge.",
  ],
  [
    "Supplies",
    "Do you bring supplies?",
    "Yes. We bring all supplies and equipment. Ask for unscented products in your notes.",
  ],
  ["Pricing", "Do you charge HST?", "Yes, Ontario HST (13%) is added after any discounts."],
  [
    "Booking",
    "Which areas do you serve?",
    "Greater Sudbury: Sudbury, Valley East (Hanmer, Val Caron, Capreol), Lively, Chelmsford, Azilda, Garson, Falconbridge, Coniston, Copper Cliff and nearby communities.",
  ],
  [
    "Commercial",
    "Do you clean offices after hours?",
    "Yes. We schedule around your hours and send one monthly invoice.",
  ],
];
