/** Company settings beyond the JSON rows: holidays (statutory + closures) and the logo. */
import "server-only";

import { z } from "zod";

import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { revalidatePublic, TAGS } from "@/server/services/content/cache";

type Actor = { id: string };
type Result = { ok: true } | { ok: false; error: string };

const holidaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  name: z.string().trim().min(2).max(80),
  isStatutory: z.boolean().default(false),
  closed: z.boolean().default(false),
});

export const listHolidays = (fromYmd: string) =>
  db.holiday.findMany({
    where: { date: { gte: new Date(`${fromYmd}T00:00:00Z`) } },
    orderBy: { date: "asc" },
  });

/** Statutory holidays drive ESA holiday pay and the holiday surcharge; "closed" removes booking slots. */
export async function addHoliday(actor: Actor, raw: unknown): Promise<Result> {
  const p = holidaySchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Invalid holiday" };
  const date = new Date(`${p.data.date}T00:00:00Z`);
  if (await db.holiday.findFirst({ where: { date, province: "ON" } }))
    return { ok: false, error: "There's already a holiday on that date." };
  const h = await db.holiday.create({ data: { ...p.data, date, province: "ON" } });
  await logAudit({
    actor,
    action: "CREATE",
    entity: "Holiday",
    entityId: h.id,
    after: { ...p.data },
  });
  await revalidatePublic([TAGS.pricing, TAGS.settings]);
  return { ok: true };
}

export async function updateHoliday(
  actor: Actor,
  id: string,
  patch: { closed?: boolean; isStatutory?: boolean },
): Promise<Result> {
  const h = await db.holiday.findUnique({ where: { id } });
  if (!h) return { ok: false, error: "Holiday not found." };
  const data = {
    closed: patch.closed ?? h.closed,
    isStatutory: patch.isStatutory ?? h.isStatutory,
  };
  await db.holiday.update({ where: { id }, data });
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "Holiday",
    entityId: id,
    before: { closed: h.closed, isStatutory: h.isStatutory },
    after: data,
  });
  return { ok: true };
}

export async function deleteHoliday(actor: Actor, id: string): Promise<Result> {
  const h = await db.holiday.findUnique({ where: { id } });
  if (!h) return { ok: false, error: "Holiday not found." };
  await db.holiday.delete({ where: { id } });
  await logAudit({
    actor,
    action: "DELETE",
    entity: "Holiday",
    entityId: id,
    before: {
      date: h.date.toISOString().slice(0, 10),
      name: h.name,
      isStatutory: h.isStatutory,
      closed: h.closed,
    },
  });
  await revalidatePublic([TAGS.pricing, TAGS.settings]);
  return { ok: true };
}

/** Images from the media library usable as the logo. */
export const logoChoices = () =>
  db.mediaAsset.findMany({
    where: { deletedAt: null, contentType: { in: ["image/png", "image/jpeg", "image/webp"] } },
    select: { id: true, filename: true, alt: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
