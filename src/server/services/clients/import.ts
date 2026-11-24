/**
 * CSV import: dry run (validate every row, nothing written) and commit (re-validate, then write in
 * chunks of 100 rows per transaction). Creates client + primary contact (+ property); existing
 * clients matched by email only gain tags and fill empty fields. One audit entry per import.
 */
import "server-only";

import { z } from "zod";

import { IMPORT_FIELDS, MAX_IMPORT_ROWS, type ImportMapping } from "@/lib/client-import";
import { can } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

import type { Actor, Ctx, Result } from "./edit";
import { summarise, validateImportRow, type ImportRowResult } from "./import-rules";

export const importSchema = z.object({
  rows: z
    .array(z.array(z.string().max(4000)).max(100))
    .min(1, "The file has no data rows")
    .max(MAX_IMPORT_ROWS, `Import at most ${MAX_IMPORT_ROWS} rows at a time`),
  mapping: z.partialRecord(
    z.enum(IMPORT_FIELDS.map((f) => f.key) as [string, ...string[]]),
    z.number().int().min(-1).max(99),
  ),
});
export type ImportInput = { rows: string[][]; mapping: ImportMapping };

/** Row result without the parsed values (the browser only needs the verdict). */
const publicRow = (r: ImportRowResult) => ({
  row: r.row,
  action: r.action,
  errors: r.errors,
  warnings: r.warnings,
  name: r.name,
});

async function validateAll(rows: string[][], mapping: ImportMapping): Promise<ImportRowResult[]> {
  const emails = [
    ...new Set(
      rows
        .map((r) =>
          mapping.email !== undefined && mapping.email >= 0
            ? (r[mapping.email] ?? "").trim().toLowerCase()
            : "",
        )
        .filter(Boolean),
    ),
  ];
  const [existing, zones] = await Promise.all([
    db.client.findMany({
      where: { email: { in: emails }, deletedAt: null },
      select: { id: true, email: true },
    }),
    db.serviceZone.findMany({
      where: { active: true, deletedAt: null },
      select: { id: true, fsaPrefixes: true, active: true },
    }),
  ]);
  const ctx = {
    existingByEmail: new Map(existing.map((c) => [c.email!.toLowerCase(), c.id])),
    zones,
  };
  const seen = new Set<string>();
  return rows.map((cells, i) => validateImportRow(cells, mapping, i + 1, ctx, seen));
}

function check(user: Actor, raw: ImportInput): Result<{ input: ImportInput }> {
  if (!can(user, "clients.export") || !can(user, "clients.edit"))
    return { ok: false, error: "You don't have permission to import clients." };
  const parsed = importSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the file." };
  const mapping = parsed.data.mapping as ImportMapping;
  if (
    ![mapping.displayName, mapping.firstName, mapping.lastName, mapping.companyName].some(
      (v) => v !== undefined && v >= 0,
    )
  )
    return {
      ok: false,
      error: "Map at least one name column (Client name, First/Last name or Company).",
    };
  return { ok: true, input: { rows: parsed.data.rows, mapping } };
}

export async function dryRunImport(user: Actor, raw: ImportInput) {
  const c = check(user, raw);
  if (!c.ok) return c;
  const results = await validateAll(c.input.rows, c.input.mapping);
  return { ok: true as const, summary: summarise(results), results: results.map(publicRow) };
}

export async function commitImport(user: Actor, raw: ImportInput, ctx: Ctx = {}) {
  const c = check(user, raw);
  if (!c.ok) return c;
  const results = await validateAll(c.input.rows, c.input.mapping);
  const good = results.filter((r) => r.action !== "error" && r.value);
  const created: string[] = [];
  const updated: string[] = [];
  for (let i = 0; i < good.length; i += 100) {
    const chunk = good.slice(i, i + 100);
    await db.$transaction(
      async (tx) => {
        for (const r of chunk) {
          const v = r.value!;
          if (r.action === "update" && r.existingId) {
            const ex = await tx.client.findUniqueOrThrow({
              where: { id: r.existingId },
              select: {
                tags: true,
                phone: true,
                companyName: true,
                notes: true,
                _count: { select: { properties: { where: { deletedAt: null } } } },
              },
            });
            await tx.client.update({
              where: { id: r.existingId },
              data: {
                tags: [...new Set([...ex.tags, ...v.tags, "imported"])],
                phone: ex.phone ?? v.phone,
                companyName: ex.companyName ?? v.companyName,
                notes: ex.notes ?? v.notes,
              },
            });
            if (v.property && !ex._count.properties)
              await tx.property.create({
                data: { ...v.property, clientId: r.existingId, createdById: user.id },
              });
            updated.push(r.existingId);
          } else {
            const [first, ...rest] = v.displayName.split(/\s+/);
            const client = await tx.client.create({
              data: {
                displayName: v.displayName,
                companyName: v.companyName,
                email: v.email,
                phone: v.phone,
                type: v.type,
                status: v.status,
                tags: [...new Set([...v.tags, "imported"])],
                notes: v.notes,
                createdById: user.id,
                billingLine1: v.property?.line1,
                billingLine2: v.property?.line2,
                billingCity: v.property?.city,
                billingPostalCode: v.property?.postalCode,
                contacts: {
                  create: {
                    firstName: v.firstName ?? (v.companyName ? v.displayName : first!),
                    lastName: v.lastName ?? (v.companyName ? null : rest.join(" ") || null),
                    email: v.email,
                    phone: v.phone,
                    isPrimary: true,
                    isBilling: true,
                    createdById: user.id,
                  },
                },
                ...(v.property
                  ? { properties: { create: { ...v.property, createdById: user.id } } }
                  : {}),
              },
              select: { id: true },
            });
            created.push(client.id);
          }
        }
      },
      { timeout: 60_000 },
    );
  }
  const summary = { ...summarise(results), created: created.length, updated: updated.length };
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "Client",
    after: { import: summary, createdIds: created, updatedIds: updated },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const, summary, results: results.map(publicRow) };
}
