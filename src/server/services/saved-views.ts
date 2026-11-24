/** Saved list views (named filter query strings) per user and module; optionally shared with the team. */
import "server-only";

import { z } from "zod";

import { db } from "@/server/db";

export const savedViewSchema = z.object({
  module: z.enum(["clients", "leads"]),
  name: z.string().trim().min(1, "Name the view").max(60),
  query: z
    .string()
    .max(1000)
    .refine((q) => !/[<>"']/.test(q), "Invalid filters"),
  shared: z.boolean().default(false),
});

export async function listViews(userId: string, module: string) {
  return db.savedView.findMany({
    where: { module, OR: [{ userId }, { shared: true }] },
    orderBy: { name: "asc" },
    select: { id: true, name: true, query: true, shared: true, userId: true },
  });
}

export async function saveView(userId: string, raw: z.input<typeof savedViewSchema>) {
  const parsed = savedViewSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Check the view." };
  const d = parsed.data;
  const view = await db.savedView.upsert({
    where: { userId_module_name: { userId, module: d.module, name: d.name } },
    create: { userId, ...d },
    update: { query: d.query, shared: d.shared },
  });
  return { ok: true as const, id: view.id };
}

/** Only the owner can delete a view. */
export async function deleteView(userId: string, id: string) {
  if (!z.uuid().safeParse(id).success) return { ok: false as const, error: "View not found." };
  const { count } = await db.savedView.deleteMany({ where: { id, userId } });
  return count
    ? { ok: true as const }
    : { ok: false as const, error: "You can only delete your own views." };
}
