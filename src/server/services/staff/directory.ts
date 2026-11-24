/** Staff directory (filters, CSV) and the shared document-status rule. */
import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { toCsv } from "@/lib/csv";
import { db } from "@/server/db";
import { addDaysYmd, torontoMinuteToUtc, torontoYmd } from "@/server/services/pricing-time";
import { weekStartOf } from "@/server/services/payroll-engine";

/** Documents every employee must hold (contractors: insurance instead of a contract). */
export const REQUIRED_DOCS = {
  EMPLOYEE: ["POLICE_CHECK", "WHMIS", "CONTRACT"],
  CONTRACTOR: ["POLICE_CHECK", "INSURANCE"],
} as const;
export type DocStatus = "ok" | "expiring" | "expired" | "missing";

/** Pure: worst status across required documents (expired > missing > expiring > ok). */
export function documentStatus(
  type: "EMPLOYEE" | "CONTRACTOR",
  docs: { type: string; expiresOn: Date | null; deletedAt?: Date | null }[],
  today: string,
): { status: DocStatus; detail: string[] } {
  const live = docs.filter((d) => !d.deletedAt);
  const soon = addDaysYmd(today, 30);
  const detail: string[] = [];
  let status: DocStatus = "ok";
  const rank = { ok: 0, expiring: 1, missing: 2, expired: 3 } as const;
  const bump = (s: DocStatus) => (status = rank[s] > rank[status] ? s : status);
  for (const req of REQUIRED_DOCS[type]) {
    const best = live
      .filter((d) => d.type === req)
      .sort(
        (a, b) => (b.expiresOn?.getTime() ?? Infinity) - (a.expiresOn?.getTime() ?? Infinity),
      )[0];
    if (!best) {
      bump("missing");
      detail.push(`${req.replace(/_/g, " ").toLowerCase()} missing`);
    }
  }
  for (const d of live) {
    if (!d.expiresOn) continue;
    const e = d.expiresOn.toISOString().slice(0, 10);
    if (e < today) {
      bump("expired");
      detail.push(`${d.type.replace(/_/g, " ").toLowerCase()} expired ${e}`);
    } else if (e <= soon) {
      bump("expiring");
      detail.push(`${d.type.replace(/_/g, " ").toLowerCase()} expires ${e}`);
    }
  }
  return { status, detail };
}

export const staffFilterSchema = z.object({
  q: z.string().trim().max(80).optional().catch(undefined),
  status: z
    .enum(["APPLICANT", "ONBOARDING", "ACTIVE", "ON_LEAVE", "OFFBOARDED"])
    .optional()
    .catch(undefined),
  type: z.enum(["EMPLOYEE", "CONTRACTOR"]).optional().catch(undefined),
  zone: z.uuid().optional().catch(undefined),
  docs: z.enum(["ok", "expiring", "expired", "missing"]).optional().catch(undefined),
});
export type StaffFilters = z.infer<typeof staffFilterSchema>;
export const parseStaffFilters = (sp: Record<string, string | string[] | undefined>) =>
  staffFilterSchema.parse(
    Object.fromEntries(
      Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v || undefined]),
    ),
  );

export async function listStaff(f: StaffFilters, now = new Date()) {
  const where: Prisma.StaffWhereInput = {
    deletedAt: null,
    status: f.status ?? { not: "APPLICANT" },
    ...(f.type ? { employmentType: f.type } : {}),
    ...(f.zone ? { zones: { some: { id: f.zone } } } : {}),
    ...(f.q
      ? {
          OR: [
            { firstName: { contains: f.q, mode: "insensitive" } },
            { lastName: { contains: f.q, mode: "insensitive" } },
            { preferredName: { contains: f.q, mode: "insensitive" } },
            { employeeNumber: { contains: f.q } },
          ],
        }
      : {}),
  };
  const today = torontoYmd(now);
  const weekStart = weekStartOf(today);
  const from = torontoMinuteToUtc(weekStart, 0);
  const to = torontoMinuteToUtc(addDaysYmd(weekStart, 7), 0);
  const staff = await db.staff.findMany({
    where,
    orderBy: [{ lastName: "asc" }],
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      photoKey: true,
      employmentType: true,
      status: true,
      maxHoursPerWeek: true,
      phone: true,
      user: {
        select: { email: true, roles: { select: { role: { select: { key: true, name: true } } } } },
      },
      zones: { select: { id: true, name: true } },
      teams: { select: { team: { select: { name: true } } } },
      documents: { where: { deletedAt: null }, select: { type: true, expiresOn: true } },
      assignments: {
        where: {
          draft: { not: "ADD" },
          job: {
            status: { notIn: ["CANCELLED", "NO_ACCESS"] },
            windowStart: { gte: from, lt: to },
          },
        },
        select: { job: { select: { estimatedMinutes: true } } },
      },
    },
  });
  const ratings = await db.$queryRaw<{ staffId: string; avg: number; n: number }[]>`
    SELECT a."staffId", AVG(j.rating)::float AS avg, COUNT(*)::int AS n FROM "Assignment" a JOIN "Job" j ON j.id = a."jobId"
    WHERE j.rating IS NOT NULL AND j."ratedAt" > now() - interval '180 days' GROUP BY a."staffId"`;
  const rows = staff.map((s) => {
    const docs = documentStatus(s.employmentType, s.documents, today);
    const r = ratings.find((x) => x.staffId === s.id);
    return {
      id: s.id,
      number: s.employeeNumber,
      name: `${s.preferredName ?? s.firstName} ${s.lastName}`,
      email: s.user.email,
      phone: s.phone,
      type: s.employmentType,
      status: s.status,
      roles: s.user.roles.map((x) => x.role.name),
      zones: s.zones.map((z) => z.name),
      team: s.teams[0]?.team.name ?? null,
      weekMinutes: s.assignments.reduce((sum, a) => sum + a.job.estimatedMinutes, 0),
      maxMinutes: s.maxHoursPerWeek * 60,
      rating: r ? Math.round(r.avg * 10) / 10 : null,
      ratings: r?.n ?? 0,
      docStatus: docs.status,
      docDetail: docs.detail,
    };
  });
  return f.docs ? rows.filter((r) => r.docStatus === f.docs) : rows;
}
export type StaffRow = Awaited<ReturnType<typeof listStaff>>[number];

export function staffCsv(rows: StaffRow[]) {
  return toCsv([
    [
      "Employee #",
      "Name",
      "Email",
      "Phone",
      "Type",
      "Status",
      "Roles",
      "Team",
      "Zones",
      "Hours this week",
      "Rating",
      "Documents",
    ],
    ...rows.map((r) => [
      r.number,
      r.name,
      r.email,
      r.phone,
      r.type,
      r.status,
      r.roles.join("|"),
      r.team,
      r.zones.join("|"),
      (r.weekMinutes / 60).toFixed(1),
      r.rating ?? "",
      r.docStatus === "ok" ? "OK" : r.docDetail.join("; "),
    ]),
  ]);
}
