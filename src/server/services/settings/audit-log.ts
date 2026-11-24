/**
 * Audit log viewer (audit.view): filter by user, entity, action and Toronto date range; before/after
 * diff per row; CSV export. Rows are append-only (DB trigger), so this service only reads.
 */
import "server-only";

import type { Prisma } from "@prisma/client";
import { fromZonedTime } from "date-fns-tz";

import { toCsv } from "@/lib/csv";
import { diffValues, showValue } from "@/lib/settings/diff";
import type { AuditFilters } from "@/lib/settings/audit";
import { db } from "@/server/db";

export const AUDIT_PAGE_SIZE = 50;
const TZ = "America/Toronto";
const nextDay = (ymd: string) =>
  new Date(Date.parse(`${ymd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export function auditWhere(f: AuditFilters): Prisma.AuditLogWhereInput {
  return {
    ...(f.actorId ? { actorId: f.actorId } : {}),
    ...(f.actorType ? { actorType: f.actorType } : {}),
    ...(f.entity ? { entityType: f.entity } : {}),
    ...(f.entityId ? { entityId: f.entityId } : {}),
    ...(f.action ? { action: f.action } : {}),
    ...(f.from || f.to
      ? {
          createdAt: {
            ...(f.from ? { gte: fromZonedTime(`${f.from}T00:00:00`, TZ) } : {}),
            ...(f.to ? { lt: fromZonedTime(`${nextDay(f.to)}T00:00:00`, TZ) } : {}),
          },
        }
      : {}),
  };
}

export async function listAudit(f: AuditFilters) {
  const where = auditWhere(f);
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (f.page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
      include: { actor: { select: { id: true, name: true, email: true } } },
    }),
    db.auditLog.count({ where }),
  ]);
  return {
    rows: rows.map((r) => ({
      ...r,
      changes: diffValues(r.before ?? undefined, r.after ?? undefined),
    })),
    total,
    pages: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)),
  };
}

/** Filter options: entity types present in the log, and people who appear as actors. */
export async function auditFilterOptions() {
  const [entities, actors] = await Promise.all([
    db.auditLog.groupBy({ by: ["entityType"], _count: true, orderBy: { entityType: "asc" } }),
    db.user.findMany({
      where: {
        auditLogs: { some: {} },
        roles: { some: { role: { key: { notIn: ["CLIENT", "CLIENT_CONTACT"] } } } },
      },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
      take: 300,
    }),
  ]);
  return { entities: entities.map((e) => e.entityType), actors };
}

const MAX_EXPORT = 50_000;

/** CSV: one line per changed field (an entry with no field changes still gets one line). */
export async function auditCsv(f: AuditFilters): Promise<{ csv: string; rows: number }> {
  const rows = await db.auditLog.findMany({
    where: auditWhere(f),
    orderBy: { createdAt: "desc" },
    take: MAX_EXPORT,
    include: { actor: { select: { name: true, email: true } } },
  });
  const when = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const out: string[][] = [
    [
      "Time (Toronto)",
      "Actor",
      "Actor email",
      "Action",
      "Entity",
      "Entity id",
      "Field",
      "Before",
      "After",
      "Reason",
      "IP",
    ],
  ];
  for (const r of rows) {
    const who =
      r.actor?.name ??
      (r.actorType === "USER"
        ? r.actorId
          ? "Deleted user"
          : "Visitor"
        : r.actorType.toLowerCase());
    const base = [
      when.format(r.createdAt),
      who,
      r.actor?.email ?? "",
      r.action,
      r.entityType,
      r.entityId ?? "",
    ];
    const changes = diffValues(r.before ?? undefined, r.after ?? undefined);
    if (!changes.length) out.push([...base, "", "", "", r.reason ?? "", r.ipAddress ?? ""]);
    for (const c of changes)
      out.push([
        ...base,
        c.path,
        showValue(c.before),
        showValue(c.after),
        r.reason ?? "",
        r.ipAddress ?? "",
      ]);
  }
  return { csv: toCsv(out), rows: rows.length };
}
