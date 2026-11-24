/**
 * Incidents: damage, injury, lost items, lockouts… with photos (staff-app photos are JobPhoto rows;
 * office uploads go in Incident.attachments), estimated and settled cost, insurance claim status and
 * number, and a resolution. Opening one from a ticket links both ways.
 */
import "server-only";

import { randomUUID } from "node:crypto";

import type { IncidentStatus, IncidentType, InsuranceClaimStatus, Prisma } from "@prisma/client";
import { z } from "zod";

import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { putPrivateObject, signedReadUrl } from "@/server/integrations/storage";
import { checkUpload } from "@/server/integrations/uploads";
import { logAudit } from "@/server/services/audit";
import type { FileInput } from "@/server/services/leads";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null };
type Attachment = { key: string; name: string; size: number; contentType: string };
type Result = { ok: true; id?: string; message?: string } | { ok: false; error: string };

export const INCIDENT_TYPES = [
  "DAMAGE",
  "INJURY",
  "LOST_ITEM",
  "LOCKOUT",
  "THEFT_ALLEGATION",
  "OTHER",
] as const satisfies readonly IncidentType[];
export const INCIDENT_STATUSES = [
  "OPEN",
  "INVESTIGATING",
  "CLAIM_FILED",
  "RESOLVED",
] as const satisfies readonly IncidentStatus[];
export const CLAIM_STATUSES = [
  "NOT_FILED",
  "FILED",
  "APPROVED",
  "DENIED",
  "PAID",
] as const satisfies readonly InsuranceClaimStatus[];
export const INCIDENT_LABEL: Record<IncidentType, string> = {
  DAMAGE: "Damage",
  INJURY: "Injury",
  LOST_ITEM: "Lost item",
  LOCKOUT: "Lockout",
  THEFT_ALLEGATION: "Theft allegation",
  OTHER: "Other",
};
const DENIED: Result = { ok: false, error: "You don't have permission to manage incidents." };
const cents = z
  .union([z.literal(""), z.coerce.number().min(0).max(1_000_000)])
  .optional()
  .transform((v) => (v === "" || v === undefined ? undefined : Math.round(Number(v) * 100)));

export async function listIncidents(f: { status?: string; type?: string } = {}) {
  return db.incident.findMany({
    where: {
      deletedAt: null,
      ...((INCIDENT_STATUSES as readonly string[]).includes(f.status ?? "")
        ? { status: f.status as IncidentStatus }
        : f.status === "open"
          ? { status: { not: "RESOLVED" } }
          : {}),
      ...((INCIDENT_TYPES as readonly string[]).includes(f.type ?? "")
        ? { type: f.type as IncidentType }
        : {}),
    },
    orderBy: { occurredAt: "desc" },
    take: 200,
    select: {
      id: true,
      type: true,
      status: true,
      claimStatus: true,
      description: true,
      occurredAt: true,
      estimatedCostCents: true,
      settledCostCents: true,
      job: { select: { id: true, number: true, client: { select: { displayName: true } } } },
      staff: { select: { firstName: true, lastName: true } },
      ticket: { select: { id: true, number: true } },
      _count: { select: { photos: true } },
    },
  });
}

export async function incidentDetail(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const i = await db.incident.findFirst({
    where: { id, deletedAt: null },
    include: {
      photos: { where: { deletedAt: null } },
      job: {
        select: {
          id: true,
          number: true,
          windowStart: true,
          client: { select: { id: true, displayName: true } },
        },
      },
      property: { select: { line1: true, city: true } },
      staff: { select: { id: true, firstName: true, lastName: true } },
      ticket: { select: { id: true, number: true, subject: true } },
    },
  });
  if (!i) return null;
  const files = [
    ...i.photos.map((p) => ({ key: p.storageKey, name: p.caption ?? "Photo from the visit" })),
    ...((i.attachments as Attachment[] | null) ?? []),
  ];
  return {
    ...i,
    files: await Promise.all(
      files.map(async (f) => ({ name: f.name, url: await signedReadUrl(f.key, 600) })),
    ),
  };
}

async function store(
  incidentId: string,
  files: FileInput[],
): Promise<{ ok: true; attachments: Attachment[] } | { ok: false; error: string }> {
  if (files.length > 8) return { ok: false, error: "Up to 8 files at a time." };
  const out: Attachment[] = [];
  for (const [i, f] of files.entries()) {
    const c = checkUpload("photo", f);
    if (!c.ok) return { ok: false, error: `${f.name}: ${c.error}` };
    const key = `incidents/${incidentId}/${randomUUID()}-${i + 1}.${c.ext}`;
    await putPrivateObject(key, f.bytes, c.contentType);
    out.push({ key, name: f.name.slice(0, 120), size: f.size, contentType: c.contentType });
  }
  return { ok: true, attachments: out };
}

export const incidentSchema = z.object({
  type: z.enum(INCIDENT_TYPES),
  description: z.string().trim().min(5, "Describe what happened").max(5000),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date"),
  jobId: z.union([z.uuid(), z.literal("")]).optional(),
  ticketId: z.union([z.uuid(), z.literal("")]).optional(),
  estimatedCost: cents,
});

export async function createIncident(
  user: Actor,
  raw: z.input<typeof incidentSchema>,
  files: FileInput[],
  ctx: Ctx = {},
): Promise<Result> {
  if (!can(user, "quality.edit")) return DENIED;
  const p = incidentSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the incident." };
  const d = p.data;
  const ticket = d.ticketId
    ? await db.ticket.findFirst({
        where: { id: d.ticketId, deletedAt: null },
        select: { id: true, jobId: true },
      })
    : null;
  const jobId = d.jobId || ticket?.jobId || null;
  const job = jobId
    ? await db.job.findFirst({
        where: { id: jobId },
        select: {
          id: true,
          propertyId: true,
          assignments: {
            where: { role: "LEAD", publishedAt: { not: null } },
            take: 1,
            select: { staffId: true },
          },
        },
      })
    : null;
  if (jobId && !job) return { ok: false, error: "Visit not found." };
  const id = randomUUID();
  const stored = await store(id, files);
  if (!stored.ok) return stored;
  await db.incident.create({
    data: {
      id,
      type: d.type,
      description: d.description,
      occurredAt: new Date(`${d.occurredOn}T17:00:00Z`),
      jobId: job?.id ?? null,
      propertyId: job?.propertyId ?? null,
      staffId: job?.assignments[0]?.staffId ?? null,
      ticketId: ticket?.id ?? null,
      estimatedCostCents: d.estimatedCost ?? null,
      attachments: stored.attachments.length
        ? (stored.attachments as unknown as Prisma.InputJsonValue)
        : undefined,
      createdById: user.id,
    },
  });
  if (ticket)
    await db.ticketMessage.create({
      data: {
        ticketId: ticket.id,
        authorType: "SYSTEM",
        authorId: user.id,
        isInternal: true,
        body: `${d.type.toLowerCase().replace("_", " ")} incident logged${d.estimatedCost ? ` (estimated $${(d.estimatedCost / 100).toFixed(2)})` : ""}.`,
      },
    });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "Incident",
    entityId: id,
    after: {
      type: d.type,
      jobId: job?.id ?? null,
      ticketId: ticket?.id ?? null,
      estimatedCostCents: d.estimatedCost ?? null,
      files: stored.attachments.length,
    },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, id, message: "Incident logged" };
}

export const incidentUpdateSchema = z.object({
  status: z.enum(INCIDENT_STATUSES),
  claimStatus: z.enum(CLAIM_STATUSES),
  insurer: z.string().trim().max(120).optional(),
  insuranceClaimNumber: z.string().trim().max(60).optional(),
  estimatedCost: cents,
  settledCost: cents,
  resolution: z.string().trim().max(5000).optional(),
});

export async function updateIncident(
  user: Actor,
  id: string,
  raw: z.input<typeof incidentUpdateSchema>,
  files: FileInput[] = [],
  ctx: Ctx = {},
): Promise<Result> {
  if (!can(user, "quality.edit")) return DENIED;
  const p = incidentUpdateSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the incident." };
  const d = p.data;
  const i = await db.incident.findFirst({ where: { id, deletedAt: null } });
  if (!i) return { ok: false, error: "Incident not found." };
  if (d.status === "RESOLVED" && !d.resolution)
    return { ok: false, error: "Write the resolution before closing the incident." };
  if (d.claimStatus !== "NOT_FILED" && !d.insuranceClaimNumber)
    return { ok: false, error: "Add the insurance claim number." };
  const stored = await store(id, files);
  if (!stored.ok) return stored;
  const data = {
    status: d.claimStatus === "FILED" && d.status === "OPEN" ? ("CLAIM_FILED" as const) : d.status,
    claimStatus: d.claimStatus,
    insurer: d.insurer || null,
    insuranceClaimNumber: d.insuranceClaimNumber || null,
    estimatedCostCents: d.estimatedCost ?? null,
    settledCostCents: d.settledCost ?? null,
    resolution: d.resolution || null,
    resolvedAt: d.status === "RESOLVED" ? (i.resolvedAt ?? new Date()) : null,
    attachments: stored.attachments.length
      ? ([
          ...((i.attachments as Attachment[] | null) ?? []),
          ...stored.attachments,
        ] as unknown as Prisma.InputJsonValue)
      : undefined,
  };
  await db.incident.update({ where: { id }, data });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Incident",
    entityId: id,
    before: { status: i.status, claimStatus: i.claimStatus, settledCostCents: i.settledCostCents },
    after: { ...data, attachments: stored.attachments.length },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, message: "Incident updated" };
}
