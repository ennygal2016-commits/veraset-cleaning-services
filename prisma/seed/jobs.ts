/** 120 jobs across the past 4 and next 4 weeks: plan visits + one-offs, statuses consistent with time. */
import type { ChecklistItem, Frequency, JobStatus, PrismaClient } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";

import type { ServiceSlug } from "./data";
import type { SeedClient, SeedProperty } from "./clients";
import {
  chance,
  dayOfWeek,
  dbDate,
  int,
  pick,
  pickWeighted,
  priceCommercial,
  priceJob,
  shiftDay,
  torontoAt,
  torontoToday,
  TZ,
} from "./util";

export const TOTAL_JOBS = 120;
const RANGE = 28;

type Plan = {
  id: string;
  clientId: string;
  property: SeedProperty;
  frequency: Frequency;
  rrule: string;
  minute: number;
  team: string;
  addOns: string[];
  service: ServiceSlug;
};

export type SeedJob = {
  id: string;
  number: number;
  clientId: string;
  clientType: string;
  propertyId: string;
  service: string;
  status: JobStatus;
  serviceDate: string;
  windowStart: Date;
  completedAt: Date | null;
  subtotalCents: number;
  surchargeCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  staffIds: string[];
  leadStaffId: string | null;
  frequency: Frequency;
};

type Ctx = {
  clients: SeedClient[];
  plans: Plan[];
  services: Record<string, string>;
  teams: Record<string, { id: string; members: string[] }>;
  staffLeads: Set<string>;
  checklists: {
    regular: { id: string; items: ChecklistItem[] };
    deep: { id: string; items: ChecklistItem[] };
  };
  addOns: Map<string, { id: string; priceCents: number; extraMinutes: number }>;
  promoId: string;
};

/** Dates for an RRULE between from and to (inclusive). Supports the shapes the seed uses. */
export function occurrences(rrule: string, anchor: string, from: string, to: string): string[] {
  const parts = Object.fromEntries(rrule.split(";").map((p) => p.split("=") as [string, string]));
  const days = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  const out: string[] = [];
  if (parts.FREQ === "WEEKLY") {
    const dow = days.indexOf(parts.BYDAY!);
    const step = 7 * Number(parts.INTERVAL ?? 1);
    let d = anchor;
    while (dayOfWeek(d) !== dow) d = shiftDay(d, 1);
    for (; d <= to; d = shiftDay(d, step)) if (d >= from) out.push(d);
  } else if (parts.FREQ === "MONTHLY") {
    const dow = days.indexOf(parts.BYDAY!.slice(-2));
    for (let m = shiftDay(from, -31).slice(0, 7); m <= to.slice(0, 7);) {
      let d = `${m}-01`;
      while (dayOfWeek(d) !== dow) d = shiftDay(d, 1);
      if (d >= from && d <= to) out.push(d);
      const [y, mo] = m.split("-").map(Number) as [number, number];
      m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
    }
  }
  return out;
}

function statusFor(offset: number, windowStart: Date, now: Date, isCommercial: boolean): JobStatus {
  if (offset < -7)
    return pickWeighted([
      ["PAID", 66],
      ["INVOICED", 20],
      ["CANCELLED", 7],
      ["NO_ACCESS", 3],
      ["COMPLETED", 4],
    ] as const);
  if (offset < 0)
    return pickWeighted([
      ["PAID", isCommercial ? 5 : 30],
      ["INVOICED", 35],
      ["COMPLETED", 28],
      ["CANCELLED", 7],
    ] as const);
  if (offset === 0) {
    const mins = (now.getTime() - windowStart.getTime()) / 60000;
    if (mins > 240) return "COMPLETED";
    if (mins > 30) return "IN_PROGRESS";
    if (mins > -45) return pick(["EN_ROUTE", "SCHEDULED"] as const); // SCHEDULED past window start = derived "late"
    return "SCHEDULED";
  }
  if (offset <= 7)
    return pickWeighted([
      ["SCHEDULED", 75],
      ["CONFIRMED", 25],
    ] as const);
  return pickWeighted([
    ["SCHEDULED", 45],
    ["CONFIRMED", 30],
    ["REQUESTED", 18],
    ["DRAFT", 7],
  ] as const);
}

const DONE: JobStatus[] = ["COMPLETED", "INVOICED", "PAID"];

export async function seedJobs(db: PrismaClient, ctx: Ctx): Promise<SeedJob[]> {
  const today = torontoToday();
  const now = new Date();
  const from = shiftDay(today, -RANGE);
  const to = shiftDay(today, RANGE);

  type Draft = {
    client: SeedClient;
    property: SeedProperty;
    service: ServiceSlug | "office-cleaning" | "commercial-cleaning";
    date: string;
    minute: number;
    frequency: Frequency;
    team: string | null;
    addOns: string[];
    planId?: string;
    forced?: JobStatus;
  };
  const drafts: Draft[] = [];

  for (const plan of ctx.plans) {
    const client = ctx.clients.find((c) => c.id === plan.clientId)!;
    for (const date of occurrences(plan.rrule, shiftDay(today, -60), from, to)) {
      drafts.push({
        client,
        property: plan.property,
        service: plan.service,
        date,
        minute: plan.minute,
        frequency: plan.frequency,
        team: plan.team,
        addOns: plan.addOns,
        planId: plan.id,
      });
    }
  }

  // Guarantee a busy "today" for the dashboard and staff app, then fill randomly.
  const residential = ctx.clients.filter(
    (c) => c.type === "RESIDENTIAL" || c.type === "AIRBNB_HOST",
  );
  const business = ctx.clients.filter(
    (c) => c.type === "COMMERCIAL" || c.type === "PROPERTY_MANAGER",
  );
  // Today's board is placed around the current Toronto time so every live state is visible:
  // done, in progress, late (window started, no check-in), en route, upcoming.
  const nowMinute =
    Number(formatInTimeZone(now, TZ, "H")) * 60 + Number(formatInTimeZone(now, TZ, "m"));
  const anchor = nowMinute >= 480 && nowMinute <= 1140 ? nowMinute : 780; // outside 8–19h, pretend it's 1 pm
  const todayPlan: [number, JobStatus][] = [
    [-300, "COMPLETED"],
    [-100, "IN_PROGRESS"],
    [-70, "IN_PROGRESS"],
    [-25, "SCHEDULED"],
    [5, "EN_ROUTE"],
    [150, "SCHEDULED"],
  ];
  let forcedToday = 0;
  while (drafts.length < TOTAL_JOBS - 1) {
    const forced = forcedToday < todayPlan.length ? todayPlan[forcedToday++] : undefined;
    let date = forced ? today : shiftDay(today, int(-RANGE, RANGE));
    if (!forced && dayOfWeek(date) === 0) date = shiftDay(date, 1); // closed Sundays
    const isBiz = chance(0.2);
    const client = isBiz ? pick(business) : pick(residential);
    const property = pick(client.properties);
    const service = isBiz
      ? client.type === "PROPERTY_MANAGER"
        ? pick(["move-in-move-out-cleaning", "deep-cleaning"] as const)
        : pick(["office-cleaning", "commercial-cleaning"] as const)
      : client.type === "AIRBNB_HOST"
        ? "airbnb-turnover-cleaning"
        : pickWeighted([
            ["regular-cleaning", 45],
            ["deep-cleaning", 30],
            ["move-in-move-out-cleaning", 15],
            ["post-construction-cleaning", 4],
            ["airbnb-turnover-cleaning", 6],
          ] as const);
    const minute = forced
      ? Math.min(1260, Math.max(420, Math.round((anchor + forced[0]) / 15) * 15))
      : service.startsWith("office") || service.startsWith("commercial")
        ? pick([1020, 1080])
        : pick([480, 540, 600, 720, 780, 840]);
    drafts.push({
      client,
      property,
      service,
      date,
      minute,
      frequency: isBiz && client.type === "COMMERCIAL" ? "CUSTOM" : "ONE_TIME",
      // Today's forced live states go to Teams B/C: Team A (Maria + Ana) runs the staff-app demo
      // visits (staff-app-demo.ts) and must not already be checked in somewhere else.
      team: forced
        ? pick(["Team B", "Team C"])
        : service === "post-construction-cleaning"
          ? "Team A"
          : client.type === "AIRBNB_HOST"
            ? "Team C"
            : pick(["Team A", "Team B", "Team C"]),
      addOns: chance(0.4) ? [pick([...ctx.addOns.keys()])] : [],
      forced: forced?.[1],
    });
  }
  drafts.sort((a, b) =>
    (a.date + String(a.minute).padStart(4, "0")).localeCompare(
      b.date + String(b.minute).padStart(4, "0"),
    ),
  );

  const jobs: SeedJob[] = [];
  let noAccessDone = false;
  for (const d of drafts) {
    const offset = Math.round((dbDate(d.date).getTime() - dbDate(today).getTime()) / 86_400_000);
    const windowStart = torontoAt(d.date, d.minute);
    const isBiz = d.service === "office-cleaning" || d.service === "commercial-cleaning";
    const price = isBiz
      ? priceCommercial(d.property.sqft > 3000 ? 4 : 3, 2)
      : priceJob({
          service: d.service as ServiceSlug,
          sizeBand: d.property.sizeBand,
          bedrooms: d.property.bedrooms,
          bathrooms: d.property.bathrooms,
          addOnSlugs: d.addOns,
          frequency: d.frequency,
          hasPets: d.property.hasPets,
          dirtiness: d.service === "deep-cleaning" && chance(0.2) ? 2 : 1,
          weekend: dayOfWeek(d.date) === 6,
          teamSize:
            d.service === "airbnb-turnover-cleaning"
              ? 1
              : d.service === "post-construction-cleaning"
                ? 3
                : 2,
        });
    let status = d.forced ?? statusFor(offset, windowStart, now, isBiz);
    if (!noAccessDone && offset < -7 && !d.planId && !isBiz && status === "PAID") {
      status = "NO_ACCESS";
      noAccessDone = true;
    }
    const unassigned =
      !d.forced && (["REQUESTED", "DRAFT"].includes(status) || (offset > 0 && chance(0.06)));
    const team = unassigned || !d.team ? null : ctx.teams[d.team]!;
    if (!team && ["EN_ROUTE", "IN_PROGRESS", ...DONE].includes(status)) status = "SCHEDULED";
    if (d.forced && !team) throw new Error("forced today job needs a team");

    const done = DONE.includes(status);
    const started = done || status === "IN_PROGRESS";
    const checkedInAt = started ? new Date(windowStart.getTime() + int(0, 40) * 60000) : null;
    const checkedOutAt =
      done && checkedInAt
        ? new Date(checkedInAt.getTime() + (price.estimatedMinutes + int(-20, 30)) * 60000)
        : null;
    const deep = [
      "deep-cleaning",
      "move-in-move-out-cleaning",
      "post-construction-cleaning",
    ].includes(d.service);
    const checklist = isBiz ? null : deep ? ctx.checklists.deep : ctx.checklists.regular;
    const members = team ? team.members.slice(0, price.teamSize) : [];
    const leadId = members.find((m) => ctx.staffLeads.has(m)) ?? null;
    const usePromo = !d.planId && !isBiz && offset < -14 && chance(0.15);
    const promoDiscount = usePromo ? Math.round(price.subtotalCents * 0.2) : 0;
    const discount = price.discountCents + promoDiscount;
    const tax = Math.round(
      ((price.subtotalCents + price.surchargeCents - discount) * 1300) / 10000,
    );

    const job = await db.job.create({
      data: {
        clientId: d.client.id,
        propertyId: d.property.id,
        serviceId: ctx.services[d.service]!,
        planId: d.planId,
        teamId: team?.id,
        status,
        serviceDate: dbDate(d.date),
        windowStart,
        windowEnd: new Date(windowStart.getTime() + 120 * 60000),
        estimatedMinutes: price.estimatedMinutes,
        teamSize: price.teamSize,
        frequency: d.frequency,
        bedrooms: d.property.bedrooms,
        bathrooms: d.property.bathrooms,
        sizeBand: d.property.sizeBand,
        hasPets: d.property.hasPets,
        subtotalCents: price.subtotalCents,
        surchargeCents: price.surchargeCents,
        discountCents: discount,
        taxCents: tax,
        totalCents: price.subtotalCents + price.surchargeCents - discount + tax,
        pricingSnapshot: {
          ...price.snapshot,
          promo: usePromo ? { code: "WELCOME20", bps: 2000 } : undefined,
        },
        promoId: usePromo ? ctx.promoId : undefined,
        checklistTemplateId: checklist?.id,
        instructions: chance(0.3)
          ? pick([
              "Focus on the kitchen please",
              "Please use unscented products",
              "Leave key in lockbox after",
              "Bedroom 2 is off limits",
            ])
          : null,
        confirmedAt: ["DRAFT", "REQUESTED"].includes(status)
          ? null
          : new Date(windowStart.getTime() - int(3, 20) * 86_400_000),
        enRouteAt:
          started || status === "EN_ROUTE" ? new Date(windowStart.getTime() - 25 * 60000) : null,
        checkedInAt,
        checkedOutAt,
        completedAt: checkedOutAt,
        cancelledAt:
          status === "CANCELLED" ? new Date(windowStart.getTime() - int(1, 96) * 3_600_000) : null,
        cancelReason:
          status === "CANCELLED"
            ? pick(["Client travelling", "Sick at home", "Rescheduled by client"])
            : null,
        cancellationFeeCents: status === "CANCELLED" && chance(0.4) ? 5000 : 0,
        internalNotes:
          status === "NO_ACCESS" ? "No answer at door; lockbox empty. Lockout fee applied." : null,
        addOns: {
          create: d.addOns.map((slug) => {
            const a = ctx.addOns.get(slug)!;
            return { addOnId: a.id, priceCents: a.priceCents, extraMinutes: a.extraMinutes };
          }),
        },
        assignments: {
          create: members.map((staffId) => ({
            staffId,
            role: staffId === leadId ? "LEAD" : "CLEANER",
            status: offset > 7 ? "ASSIGNED" : "ACKNOWLEDGED",
            acknowledgedAt: offset > 7 ? null : new Date(),
          })),
        },
        checklistResults: checklist
          ? {
              create: checklist.items.map((item, i) => ({
                checklistItemId: item.id,
                room: item.room,
                label: item.label,
                sortOrder: item.sortOrder,
                status:
                  done || (status === "IN_PROGRESS" && i < checklist.items.length / 2)
                    ? "DONE"
                    : "PENDING",
                completedById: done ? members[i % Math.max(1, members.length)] : null,
                completedAt: done ? checkedOutAt : null,
              })),
            }
          : undefined,
        photos: done
          ? {
              create: (["BEFORE", "AFTER"] as const).map((kind) => ({
                kind,
                storageKey: `seed/jobs/${d.date}/${kind.toLowerCase()}-${int(1000, 9999)}.jpg`,
                takenAt: kind === "BEFORE" ? checkedInAt : checkedOutAt,
                uploadedById: members[0],
              })),
            }
          : undefined,
        timeEntries: started
          ? {
              create: members.map((staffId) => ({
                staffId,
                clockInAt: checkedInAt!,
                clockOutAt: checkedOutAt,
                clockInDistanceM: int(4, 120),
                travelMinutes: int(10, 35),
                mileageKm: int(0, 18),
                tipsCents: done && chance(0.15) ? int(1, 4) * 500 : 0,
                status: !done ? "OPEN" : offset < -14 ? "APPROVED" : "SUBMITTED",
                approvedAt: done && offset < -14 ? checkedOutAt : null,
              })),
            }
          : undefined,
      },
    });
    jobs.push({
      id: job.id,
      number: job.number,
      clientId: d.client.id,
      clientType: d.client.type,
      propertyId: d.property.id,
      service: d.service,
      status,
      serviceDate: d.date,
      windowStart,
      completedAt: checkedOutAt,
      subtotalCents: job.subtotalCents,
      surchargeCents: job.surchargeCents,
      discountCents: job.discountCents,
      taxCents: job.taxCents,
      totalCents: job.totalCents,
      staffIds: members,
      leadStaffId: leadId,
      frequency: d.frequency,
    });
  }
  return jobs;
}

export const torontoLabel = (d: Date) => formatInTimeZone(d, TZ, "EEE, MMM d");
