/**
 * Client writes: create, update (status/type/details), bulk tags, notes, files, SMS from the profile,
 * preferred / do-not-send cleaners. Every write checks clients.edit and is audited.
 */
import "server-only";

import { randomUUID } from "node:crypto";

import { z } from "zod";

import { normalizePostal } from "@/lib/postal";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { toE164 } from "@/server/integrations/sms";
import {
  ATTACHMENT_TYPES as FILE_TYPES,
  MAX_ATTACHMENT_BYTES as MAX_FILE_BYTES,
  attachmentContentOk as sniffOk,
} from "@/server/integrations/attachments";
import { putPrivateObject } from "@/server/integrations/storage";
import { logAudit } from "@/server/services/audit";

export type Actor = Pick<AuthUser, "id" | "permissions">;
export type Ctx = { ip?: string | null; userAgent?: string | null };
export type Result<T = object> =
  ({ ok: true } & T) | { ok: false; error: string; fieldErrors?: Record<string, string> };

export const DENIED = { ok: false as const, error: "You don't have permission to change clients." };
export const isId = (id: string) => z.uuid().safeParse(id).success;
export const fieldErrors = (e: z.ZodError) =>
  Object.fromEntries(e.issues.map((i) => [String(i.path[0]), i.message]));
const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);

export const clientSchema = z.object({
  displayName: z.string().trim().min(2, "Enter the client's name").max(160),
  companyName: opt(160),
  type: z.enum(["RESIDENTIAL", "COMMERCIAL", "PROPERTY_MANAGER", "AIRBNB_HOST"]),
  status: z.enum(["LEAD", "ACTIVE", "PAUSED", "CHURNED", "BLACKLISTED"]),
  email: z
    .union([z.literal(""), z.email("Enter a valid email")])
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
  phone: z
    .string()
    .trim()
    .max(30)
    .optional()
    .refine((v) => !v || toE164(v) !== null, "Enter a 10-digit phone number")
    .transform((v) => (v ? toE164(v) : null)),
  billingLine1: opt(200),
  billingLine2: opt(100),
  billingCity: opt(80),
  billingPostalCode: z
    .string()
    .trim()
    .max(10)
    .optional()
    .refine((v) => !v || normalizePostal(v) !== null, "Enter a valid postal code")
    .transform((v) => (v ? normalizePostal(v) : null)),
  paymentTermsDays: z.coerce.number().int().min(0).max(90).default(0),
  consolidatedBilling: z.boolean().default(false),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(40)).max(20).default([]),
  notes: opt(4000),
  /** Required when blacklisting: recorded in the audit log */
  statusReason: z.string().trim().max(300).optional(),
});
export type ClientInput = z.input<typeof clientSchema>;

export async function createClient(
  user: Actor,
  raw: ClientInput,
  ctx: Ctx = {},
): Promise<Result<{ clientId: string }>> {
  if (!can(user, "clients.edit")) return DENIED;
  const parsed = clientSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the client details.",
      fieldErrors: fieldErrors(parsed.error),
    };
  const d = { ...parsed.data };
  delete d.statusReason;
  if (
    d.email &&
    (await db.client.findFirst({
      where: { email: d.email, deletedAt: null },
      select: { id: true },
    }))
  )
    return {
      ok: false,
      error: "A client with that email already exists.",
      fieldErrors: { email: "Already used by another client" },
    };
  const [first, ...rest] = d.displayName.split(/\s+/);
  const client = await db.client.create({
    data: {
      ...d,
      tags: [...new Set(d.tags)],
      createdById: user.id,
      contacts: {
        create: {
          firstName: d.type === "RESIDENTIAL" ? first! : d.displayName,
          lastName: d.type === "RESIDENTIAL" ? rest.join(" ") || null : null,
          email: d.email,
          phone: d.phone,
          isPrimary: true,
          isBilling: true,
          createdById: user.id,
        },
      },
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "Client",
    entityId: client.id,
    after: { displayName: d.displayName, type: d.type, status: d.status },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, clientId: client.id };
}

export async function updateClient(
  user: Actor,
  id: string,
  raw: ClientInput,
  ctx: Ctx = {},
): Promise<Result> {
  if (!can(user, "clients.edit") || !isId(id)) return DENIED;
  const parsed = clientSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the client details.",
      fieldErrors: fieldErrors(parsed.error),
    };
  const { statusReason, ...d } = parsed.data;
  const before = await db.client.findFirst({ where: { id, deletedAt: null } });
  if (!before) return { ok: false, error: "Client not found." };
  if (before.anonymisedAt)
    return { ok: false, error: "This client was anonymised and can't be edited." };
  if (d.status === "BLACKLISTED" && before.status !== "BLACKLISTED" && !statusReason)
    return {
      ok: false,
      error: "Give a reason for blacklisting.",
      fieldErrors: { statusReason: "Required when blacklisting" },
    };
  if (
    d.email &&
    d.email !== before.email &&
    (await db.client.findFirst({
      where: { email: d.email, deletedAt: null, id: { not: id } },
      select: { id: true },
    }))
  )
    return {
      ok: false,
      error: "Another client already uses that email.",
      fieldErrors: { email: "Already used by another client" },
    };
  await db.client.update({ where: { id }, data: { ...d, tags: [...new Set(d.tags)] } });
  const changed = Object.fromEntries(
    Object.entries(d).filter(
      ([k, v]) => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify(v),
    ),
  );
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Client",
    entityId: id,
    before: Object.fromEntries(
      Object.keys(changed).map((k) => [k, (before as Record<string, unknown>)[k]]),
    ),
    after: changed,
    reason: statusReason || undefined,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export const bulkTagSchema = z.object({
  clientIds: z.array(z.uuid()).min(1, "Select clients").max(2000),
  tag: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Enter a tag")
    .max(40)
    .regex(/^[a-z0-9][a-z0-9 _-]*$/, "Letters, numbers, spaces, - and _ only"),
  mode: z.enum(["add", "remove"]),
});

export async function bulkTag(
  user: Actor,
  raw: z.input<typeof bulkTagSchema>,
  ctx: Ctx = {},
): Promise<Result<{ changed: number }>> {
  if (!can(user, "clients.edit")) return DENIED;
  const parsed = bulkTagSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the tag." };
  const { clientIds, mode } = parsed.data;
  const tag = parsed.data.tag.replace(/\s+/g, "-");
  const rows = await db.client.findMany({
    where: { id: { in: clientIds }, deletedAt: null },
    select: { id: true, tags: true },
  });
  const targets = rows.filter((r) =>
    mode === "add" ? !r.tags.includes(tag) : r.tags.includes(tag),
  );
  await db.$transaction(
    targets.map((r) =>
      db.client.update({
        where: { id: r.id },
        data: { tags: mode === "add" ? [...r.tags, tag] : r.tags.filter((t) => t !== tag) },
      }),
    ),
  );
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Client",
    after: { bulkTag: { tag, mode, clientIds: targets.map((t) => t.id) } },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, changed: targets.length };
}

export async function addNote(
  user: Actor,
  clientId: string,
  body: string,
  ctx: Ctx = {},
): Promise<Result> {
  if (!can(user, "clients.edit") || !isId(clientId)) return DENIED;
  const text = String(body ?? "").trim();
  if (text.length < 2 || text.length > 4000)
    return {
      ok: false,
      error: "Write a note (up to 4,000 characters).",
      fieldErrors: { body: "Write a note" },
    };
  const note = await db.clientNote.create({ data: { clientId, body: text, authorId: user.id } });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "ClientNote",
    entityId: note.id,
    after: { clientId },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function updateNote(
  user: Actor,
  noteId: string,
  patch: { pinned?: boolean; delete?: boolean },
  ctx: Ctx = {},
): Promise<Result> {
  if (!can(user, "clients.edit") || !isId(noteId)) return DENIED;
  const note = await db.clientNote.findFirst({ where: { id: noteId, deletedAt: null } });
  if (!note) return { ok: false, error: "Note not found." };
  await db.clientNote.update({
    where: { id: noteId },
    data: patch.delete ? { deletedAt: new Date() } : { pinned: Boolean(patch.pinned) },
  });
  await logAudit({
    actor: { id: user.id },
    action: patch.delete ? "DELETE" : "UPDATE",
    entity: "ClientNote",
    entityId: noteId,
    after: patch,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function uploadFile(
  user: Actor,
  clientId: string,
  file: { name: string; type: string; bytes: Uint8Array },
  ctx: Ctx = {},
): Promise<Result> {
  if (!can(user, "clients.edit") || !isId(clientId)) return DENIED;
  const ext = FILE_TYPES[file.type];
  if (!ext) return { ok: false, error: "Upload a PDF, image, CSV, Word or Excel file." };
  if (file.bytes.byteLength > MAX_FILE_BYTES)
    return { ok: false, error: "Files must be 10 MB or smaller." };
  if (!sniffOk(file.type, file.bytes))
    return { ok: false, error: "That file's contents don't match its type." };
  const key = `clients/${clientId}/${randomUUID()}.${ext}`;
  await putPrivateObject(key, file.bytes, file.type);
  const row = await db.clientFile.create({
    data: {
      clientId,
      name: file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 200) || `file.${ext}`,
      storageKey: key,
      contentType: file.type,
      sizeBytes: file.bytes.byteLength,
      uploadedById: user.id,
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "ClientFile",
    entityId: row.id,
    after: { clientId, name: row.name, sizeBytes: row.sizeBytes },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function deleteFile(user: Actor, fileId: string, ctx: Ctx = {}): Promise<Result> {
  if (!can(user, "clients.edit") || !isId(fileId)) return DENIED;
  const { count } = await db.clientFile.updateMany({
    where: { id: fileId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  if (!count) return { ok: false, error: "File not found." };
  await logAudit({
    actor: { id: user.id },
    action: "DELETE",
    entity: "ClientFile",
    entityId: fileId,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

/** One-off SMS from the profile; logged as a Notification (shows in the activity feed). */
/**
 * Two-way SMS from the client profile: the text goes out from the business number into the client's
 * SMS conversation in the support inbox (opened if needed), so their replies land in the same thread.
 */
export async function sendClientSms(
  user: Actor,
  clientId: string,
  body: string,
  ctx: Ctx = {},
): Promise<Result & { ticketId?: string }> {
  if (!can(user, "clients.edit") || !can(user, "support.edit") || !isId(clientId)) return DENIED;
  const text = String(body ?? "").trim();
  if (text.length < 2 || text.length > 480)
    return {
      ok: false,
      error: "Write a message (up to 480 characters).",
      fieldErrors: { body: "Write a message" },
    };
  const { smsConversationFor, replyToTicket } = await import("@/server/services/support/tickets");
  const conv = await smsConversationFor(user, clientId);
  if (!conv.ok) return conv;
  const r = await replyToTicket(user, { ticketId: conv.ticketId, mode: "sms", body: text }, ctx);
  return r.ok ? { ok: true, ticketId: conv.ticketId } : r;
}

export const preferenceSchema = z.object({
  staffId: z.uuid({ message: "Choose a cleaner" }),
  kind: z.enum(["PREFERRED", "BLOCKED"]),
  propertyId: z.union([z.literal(""), z.uuid()]).optional(),
  reason: z.string().trim().max(300).optional(),
});

export async function setPreference(
  user: Actor,
  clientId: string,
  raw: z.input<typeof preferenceSchema> | { remove: string },
  ctx: Ctx = {},
): Promise<Result> {
  if (!can(user, "clients.edit") || !isId(clientId)) return DENIED;
  if ("remove" in raw) {
    const { count } = await db.cleanerPreference.deleteMany({
      where: { id: String(raw.remove), clientId },
    });
    if (count)
      await logAudit({
        actor: { id: user.id },
        action: "DELETE",
        entity: "CleanerPreference",
        entityId: String(raw.remove),
        after: { clientId },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
    return count ? { ok: true } : { ok: false, error: "Not found." };
  }
  const parsed = preferenceSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the cleaner preference.",
      fieldErrors: fieldErrors(parsed.error),
    };
  const d = parsed.data;
  if (
    d.propertyId &&
    !(await db.property.findFirst({ where: { id: d.propertyId, clientId }, select: { id: true } }))
  )
    return { ok: false, error: "Choose one of this client's properties." };
  const existing = await db.cleanerPreference.findFirst({
    where: { clientId, staffId: d.staffId, propertyId: d.propertyId || null },
  });
  const row = existing
    ? await db.cleanerPreference.update({
        where: { id: existing.id },
        data: { kind: d.kind, reason: d.reason || null },
      })
    : await db.cleanerPreference.create({
        data: {
          clientId,
          staffId: d.staffId,
          propertyId: d.propertyId || null,
          kind: d.kind,
          reason: d.reason || null,
          createdById: user.id,
        },
      });
  await logAudit({
    actor: { id: user.id },
    action: existing ? "UPDATE" : "CREATE",
    entity: "CleanerPreference",
    entityId: row.id,
    after: { clientId, staffId: d.staffId, kind: d.kind },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}
