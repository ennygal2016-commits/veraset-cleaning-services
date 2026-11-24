/** Office users, staff (8, two team leads), teams, pay rules, availability, documents. */
import type { PrismaClient } from "@prisma/client";

import { encrypt } from "../../src/server/crypto";

import { STAFF } from "./names";
import { dbDate, int, phone, shiftDay, torontoToday } from "./util";

export const DOMAIN = "brightnest.test"; // reserved TLD — never routable

export async function seedPeople(
  db: PrismaClient,
  ctx: { roles: Record<string, string>; zones: { id: string; city: string }[] },
  passwordHash: string,
) {
  const today = torontoToday();
  const user = (email: string, name: string, roleKeys: string[]) =>
    db.user.create({
      data: {
        email,
        name,
        phone: phone("705"),
        passwordHash,
        emailVerified: new Date(),
        roles: { create: roleKeys.map((k) => ({ roleId: ctx.roles[k]! })) },
      },
    });

  const owner = await user(`owner@${DOMAIN}`, "Olivia Martin", ["OWNER"]);
  const office = await user(`office@${DOMAIN}`, "Samir Haddad", ["OFFICE_MANAGER"]);
  const finance = await user(`finance@${DOMAIN}`, "Helen Park", ["FINANCE"]);

  const defaultHourly = await db.payRule.create({
    data: {
      name: "Cleaner hourly (default)",
      type: "HOURLY",
      hourlyRateCents: 2200,
      mileageRateCents: 55,
      effectiveFrom: dbDate("2026-01-01"),
    },
  });
  const leadHourly = await db.payRule.create({
    data: {
      name: "Team lead hourly",
      type: "HOURLY",
      hourlyRateCents: 2600,
      mileageRateCents: 55,
      effectiveFrom: dbDate("2026-01-01"),
    },
  });
  const contractorRule = await db.payRule.create({
    data: {
      name: "Contractor — 45% of job value",
      type: "PERCENT_OF_JOB",
      percentBps: 4500,
      paidTravel: false,
      effectiveFrom: dbDate("2026-01-01"),
    },
  });

  const teams: Record<string, { id: string; members: string[] }> = {};
  for (const name of ["Team A", "Team B", "Team C"]) {
    const t = await db.team.create({ data: { name, paySplit: { mode: "equal" } } });
    teams[name] = { id: t.id, members: [] };
  }

  const coreZones = ctx.zones.filter((z) => z.city === "sudbury").map((z) => ({ id: z.id }));
  const otherZones = ctx.zones.filter((z) => z.city !== "sudbury").map((z) => ({ id: z.id }));

  const staff: {
    id: string;
    userId: string;
    email: string;
    name: string;
    lead: boolean;
    team: string;
  }[] = [];
  for (const [i, s] of STAFF.entries()) {
    const email = `${s.first.toLowerCase()}.${s.last.toLowerCase()}@${DOMAIN}`;
    const u = await user(email, `${s.first} ${s.last}`, [s.lead ? "TEAM_LEAD" : "CLEANER"]);
    const hireDate = shiftDay(today, -int(90, 900));
    const st = await db.staff.create({
      data: {
        userId: u.id,
        employeeNumber: `E-${String(101 + i)}`,
        firstName: s.first,
        lastName: s.last,
        phone: u.phone,
        employmentType: s.type,
        status: "ACTIVE",
        hiringStage: "HIRED",
        hireDate: dbDate(hireDate),
        skills: [...s.skills],
        languages: [...s.languages],
        hasVehicle: s.lead || i % 3 === 0,
        uniformSize: ["S", "M", "L"][i % 3],
        emergencyContactName: `Emergency contact ${i + 1}`,
        emergencyContactPhone: phone("249"),
        // Fake values in an obviously invalid range; encrypted like real ones.
        sinEnc: encrypt(`000 000 ${String(100 + i).padStart(3, "0")}`, "Staff.sin"),
        bankAccountEnc: encrypt(`00${i}12-004-${String(1000000 + i * 7919)}`, "Staff.bankAccount"),
        backgroundCheckDate: dbDate(shiftDay(hireDate, -14)),
        defaultPayRuleId:
          s.type === "CONTRACTOR" ? contractorRule.id : s.lead ? leadHourly.id : defaultHourly.id,
        zones: {
          connect:
            s.team === "Team C"
              ? otherZones
              : i % 2 === 0
                ? coreZones
                : [...coreZones, ...otherZones.slice(0, 2)],
        },
        availability: {
          create: [1, 2, 3, 4, 5, ...(i % 2 === 0 ? [6] : [])].map((d) => ({
            dayOfWeek: d,
            startMinute: 480,
            endMinute: s.lead ? 1080 : 1020,
          })),
        },
        documents: {
          create: [
            {
              type: "POLICE_CHECK",
              name: "Police vulnerable sector check",
              issuedOn: dbDate(shiftDay(hireDate, -14)),
              expiresOn: dbDate(shiftDay(today, i === 2 ? 21 : 300)),
              verifiedById: office.id,
              verifiedAt: new Date(),
            },
            {
              type: "WHMIS",
              name: "WHMIS 2015 certificate",
              issuedOn: dbDate(hireDate),
              expiresOn: dbDate(shiftDay(today, i === 5 ? 12 : 400)),
            },
            {
              type: "CONTRACT",
              name:
                s.type === "CONTRACTOR"
                  ? "Independent contractor agreement"
                  : "Employment agreement",
              issuedOn: dbDate(hireDate),
            },
            ...(s.type === "CONTRACTOR"
              ? [
                  {
                    type: "INSURANCE" as const,
                    name: "Liability insurance",
                    expiresOn: dbDate(shiftDay(today, 180)),
                  },
                ]
              : []),
          ],
        },
        teams: { create: { teamId: teams[s.team]!.id, isLead: s.lead } },
      },
    });
    teams[s.team]!.members.push(st.id);
    staff.push({
      id: st.id,
      userId: u.id,
      email,
      name: `${s.first} ${s.last}`,
      lead: s.lead,
      team: s.team,
    });
  }

  // One pending time-off request and one approved, so the HR screens have data.
  await db.timeOffRequest.createMany({
    data: [
      {
        staffId: staff[3]!.id,
        startsAt: new Date(`${shiftDay(today, 10)}T13:00:00Z`),
        endsAt: new Date(`${shiftDay(today, 12)}T23:00:00Z`),
        reason: "Family visit",
        status: "PENDING",
      },
      {
        staffId: staff[6]!.id,
        startsAt: new Date(`${shiftDay(today, 3)}T13:00:00Z`),
        endsAt: new Date(`${shiftDay(today, 3)}T23:00:00Z`),
        reason: "Appointment",
        status: "APPROVED",
        reviewedById: office.id,
        reviewedAt: new Date(),
      },
    ],
  });

  return { owner, office, finance, staff, teams };
}
