/**
 * Admin CMS: service page copy, FAQs (grouped by topic, drag to reorder), team bios and 301 redirects.
 * Saves are audited and revalidate the pages that show them.
 */
import "server-only";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { publishState, type PublishAction } from "@/lib/marketing/publishing";
import { checkRedirect } from "@/lib/marketing/redirects";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { revalidatePublic, TAGS } from "@/server/services/content/cache";

type Actor = { id: string };
const fail = (error: string, field?: string) => ({ ok: false as const, error, field });

// ─── Service pages ───────────────────────────────────────────────────────────────
const opt = (max: number) => z.string().trim().max(max).optional().default("");
const serviceSchema = z.object({
  id: z.uuid(),
  eyebrow: opt(80),
  heroTitle: opt(150),
  heroIntro: opt(600),
  cardDescription: opt(300),
  description: opt(2000),
  ctaTitle: opt(150),
  ctaText: opt(300),
  seoTitle: opt(70),
  seoDescription: opt(200),
  typicalHoursMin: z.number().int().min(0).max(24).nullable().optional(),
  typicalHoursMax: z.number().int().min(0).max(24).nullable().optional(),
});
export type ServicePageInput = z.input<typeof serviceSchema>;

export async function saveServicePage(actor: Actor, raw: ServicePageInput) {
  const p = serviceSchema.safeParse(raw);
  if (!p.success) return fail(p.error.issues[0]!.message, String(p.error.issues[0]!.path[0]));
  const { id, ...d } = p.data;
  if (
    d.typicalHoursMin != null &&
    d.typicalHoursMax != null &&
    d.typicalHoursMin > d.typicalHoursMax
  )
    return fail("Typical hours: the minimum is above the maximum.", "typicalHoursMin");
  const nul = (s: string) => s || null;
  const s = await db.service.update({
    where: { id },
    data: {
      eyebrow: nul(d.eyebrow),
      heroTitle: nul(d.heroTitle),
      heroIntro: nul(d.heroIntro),
      cardDescription: nul(d.cardDescription),
      description: nul(d.description),
      ctaTitle: nul(d.ctaTitle),
      ctaText: nul(d.ctaText),
      seoTitle: nul(d.seoTitle),
      seoDescription: nul(d.seoDescription),
      typicalHoursMin: d.typicalHoursMin ?? null,
      typicalHoursMax: d.typicalHoursMax ?? null,
    },
  });
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "Service",
    entityId: id,
    after: { marketing: true },
  });
  await revalidatePublic(
    [TAGS.services],
    [`/cleaning-services/${s.slug}`, "/cleaning-services", "/"],
  );
  return { ok: true as const, id };
}

// ─── FAQs ────────────────────────────────────────────────────────────────────────
const faqSchema = z.object({
  id: z.uuid().optional(),
  question: z.string().trim().min(5, "Write the question").max(300),
  answer: z.string().trim().min(5, "Write the answer").max(3000),
  category: z.string().trim().min(2, "Choose a topic").max(60),
  serviceId: z
    .union([z.literal(""), z.uuid()])
    .optional()
    .default(""),
  featured: z.boolean().default(false),
  published: z.boolean().default(true),
});
export type FaqInput = z.input<typeof faqSchema>;

export async function saveFaq(actor: Actor, raw: FaqInput) {
  const p = faqSchema.safeParse(raw);
  if (!p.success) return fail(p.error.issues[0]!.message, String(p.error.issues[0]!.path[0]));
  const d = p.data;
  const data = {
    question: d.question,
    answer: d.answer,
    category: d.category,
    serviceId: d.serviceId || null,
    featured: d.featured,
    status: d.published ? ("PUBLISHED" as const) : ("DRAFT" as const),
  };
  const sortOrder = d.id
    ? undefined
    : ((
        await db.faq.aggregate({
          where: { category: d.category, deletedAt: null },
          _max: { sortOrder: true },
        })
      )._max.sortOrder ?? 0) + 1;
  const row = d.id
    ? await db.faq.update({ where: { id: d.id }, data })
    : await db.faq.create({ data: { ...data, sortOrder: sortOrder!, createdById: actor.id } });
  await logAudit({
    actor,
    action: d.id ? "UPDATE" : "CREATE",
    entity: "Faq",
    entityId: row.id,
    after: { category: d.category, status: data.status },
  });
  await revalidatePublic([TAGS.faqs], ["/faq", "/"]);
  return { ok: true as const, id: row.id };
}

/** New order for one topic (ids top → bottom). Moving between topics = saveFaq with a new category. */
export async function reorderFaqs(actor: Actor, category: string, ids: string[]) {
  if (!ids.length || ids.length > 500 || new Set(ids).size !== ids.length)
    return fail("Nothing to reorder.");
  const rows = await db.faq.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, category: true },
  });
  if (rows.length !== ids.length || rows.some((r) => r.category !== category))
    return fail("The list changed. Reload and try again.");
  await db.$transaction(
    ids.map((id, i) => db.faq.update({ where: { id }, data: { sortOrder: i + 1 } })),
  );
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "Faq",
    reason: `Reordered ${category} (${ids.length})`,
  });
  await revalidatePublic([TAGS.faqs], ["/faq", "/"]);
  return { ok: true as const };
}

export async function deleteFaq(actor: Actor, id: string) {
  await db.faq.update({ where: { id }, data: { deletedAt: new Date() } });
  await logAudit({ actor, action: "DELETE", entity: "Faq", entityId: id });
  await revalidatePublic([TAGS.faqs], ["/faq", "/"]);
  return { ok: true as const };
}

// ─── Team bios ───────────────────────────────────────────────────────────────────
const teamSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Add a name").max(80),
  role: z.string().trim().min(2, "Add a role").max(80),
  bio: z.string().trim().min(10, "Write a short bio").max(800),
  photoId: z
    .union([z.literal(""), z.uuid()])
    .optional()
    .default(""),
  action: z.enum(["draft", "publish", "schedule", "archive"]),
  publishAt: z.string().optional().default(""),
});
export type TeamInput = z.input<typeof teamSchema>;

export async function saveTeamBio(actor: Actor, raw: TeamInput, now = new Date()) {
  const p = teamSchema.safeParse(raw);
  if (!p.success) return fail(p.error.issues[0]!.message, String(p.error.issues[0]!.path[0]));
  const d = p.data;
  const current = d.id
    ? await db.teamBio.findFirst({ where: { id: d.id, deletedAt: null } })
    : null;
  const state = publishState(d.action as PublishAction, {
    at: d.publishAt ? new Date(d.publishAt) : null,
    current: current?.publishedAt ?? null,
    now,
  });
  if (!state.ok) return fail(state.error, "publishAt");
  const data = {
    name: d.name,
    role: d.role,
    bio: d.bio,
    photoId: d.photoId || null,
    status: state.status,
    publishedAt: state.publishedAt,
  };
  const sortOrder = current
    ? undefined
    : ((await db.teamBio.aggregate({ where: { deletedAt: null }, _max: { sortOrder: true } }))._max
        .sortOrder ?? 0) + 1;
  const row = current
    ? await db.teamBio.update({ where: { id: current.id }, data })
    : await db.teamBio.create({ data: { ...data, sortOrder: sortOrder!, createdById: actor.id } });
  await logAudit({
    actor,
    action: current ? "UPDATE" : "CREATE",
    entity: "TeamBio",
    entityId: row.id,
    after: { name: d.name, status: state.status },
  });
  await revalidatePublic([TAGS.team], ["/about"]);
  return { ok: true as const, id: row.id };
}

export async function reorderTeam(actor: Actor, ids: string[]) {
  await db.$transaction(
    ids
      .slice(0, 200)
      .map((id, i) => db.teamBio.update({ where: { id }, data: { sortOrder: i + 1 } })),
  );
  await logAudit({ actor, action: "UPDATE", entity: "TeamBio", reason: "Reordered team" });
  await revalidatePublic([TAGS.team], ["/about"]);
  return { ok: true as const };
}

export async function deleteTeamBio(actor: Actor, id: string) {
  await db.teamBio.update({ where: { id }, data: { deletedAt: new Date() } });
  await logAudit({ actor, action: "DELETE", entity: "TeamBio", entityId: id });
  await revalidatePublic([TAGS.team], ["/about"]);
  return { ok: true as const };
}

// ─── Redirects ───────────────────────────────────────────────────────────────────
export const listRedirects = () => db.redirect.findMany({ orderBy: { fromPath: "asc" } });

export async function saveRedirect(
  actor: Actor,
  input: { id?: string; from: string; to: string; permanent: boolean; note?: string },
) {
  const existing = await db.redirect.findMany({
    select: { id: true, fromPath: true, toPath: true },
  });
  const check = checkRedirect({ from: input.from, to: input.to, id: input.id }, existing);
  if (!check.ok) return fail(check.error);
  const data = {
    fromPath: check.fromPath,
    toPath: check.toPath,
    permanent: input.permanent,
    note: input.note?.trim().slice(0, 200) || null,
  };
  try {
    const row = input.id
      ? await db.redirect.update({ where: { id: input.id }, data })
      : await db.redirect.create({ data: { ...data, createdById: actor.id } });
    await logAudit({
      actor,
      action: input.id ? "UPDATE" : "CREATE",
      entity: "Redirect",
      entityId: row.id,
      after: data,
    });
    return { ok: true as const, id: row.id };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
      return fail(`${check.fromPath} already redirects somewhere.`);
    throw err;
  }
}

export async function deleteRedirect(actor: Actor, id: string) {
  const r = await db.redirect.delete({ where: { id } });
  await logAudit({
    actor,
    action: "DELETE",
    entity: "Redirect",
    entityId: id,
    before: { fromPath: r.fromPath, toPath: r.toPath },
  });
  return { ok: true as const };
}

/** Middleware table: fromPath → target. Cached per process for 15 s. */
let table: { at: number; map: Map<string, { toPath: string; permanent: boolean }> } | null = null;
export async function redirectTable(now = Date.now()) {
  if (table && now - table.at < 15_000) return table.map;
  const rows = await db.redirect.findMany({
    select: { fromPath: true, toPath: true, permanent: true },
  });
  table = {
    at: now,
    map: new Map(rows.map((r) => [r.fromPath, { toPath: r.toPath, permanent: r.permanent }])),
  };
  return table.map;
}

/** Fire-and-forget hit counter (never blocks the redirect). */
export function countRedirectHit(fromPath: string) {
  void db.redirect
    .updateMany({ where: { fromPath }, data: { hits: { increment: 1 }, lastHitAt: new Date() } })
    .catch(() => undefined);
}
