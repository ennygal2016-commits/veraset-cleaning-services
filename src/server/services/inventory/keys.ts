/**
 * Key register. Each client key/fob has a tag (K-0042, never the address on the key), a status and a
 * current holder. Sign-out and sign-in need the person's drawn signature (PNG, private storage) and
 * typed name; every change is a KeyMovement with a timestamp and who recorded it. Keys out longer than
 * 24 h alert the office and the holder once per sign-out (worker "keys.overdue", hourly) and show on
 * the dashboard. Offboarding can't finish while someone still holds keys (staff/hr.ts).
 */
import "server-only";

import { randomUUID } from "node:crypto";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { keyTag, KEY_OVERDUE_HOURS } from "@/lib/inventory";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { putPrivateObject, signedReadUrl } from "@/server/integrations/storage";
import { checkUpload } from "@/server/integrations/uploads";
import { logAudit } from "@/server/services/audit";
import { nextSequence } from "@/server/services/billing/settings";
import { notifyStaff, notifyUser } from "@/server/services/notifications";

import type { InvResult } from "./stock";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
const DENIED: InvResult = { ok: false, error: "You don't have permission to manage keys." };
const MAX_SIGNATURE_BYTES = 300 * 1024;

export async function listKeys(f: { view?: string; q?: string } = {}, now = new Date()) {
  const cutoff = new Date(now.getTime() - KEY_OVERDUE_HOURS * 3_600_000);
  const where: Prisma.KeyRecordWhereInput = {
    deletedAt: null,
    ...(f.view === "out"
      ? { status: "CHECKED_OUT" }
      : f.view === "overdue"
        ? { status: "CHECKED_OUT", checkedOutAt: { lt: cutoff } }
        : f.view === "office"
          ? { status: "IN_OFFICE" }
          : f.view === "all"
            ? {}
            : { status: { in: ["IN_OFFICE", "CHECKED_OUT"] } }),
    ...(f.q
      ? {
          OR: [
            { tag: { contains: f.q, mode: "insensitive" } },
            { client: { displayName: { contains: f.q, mode: "insensitive" } } },
            { property: { line1: { contains: f.q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const [rows, counts] = await Promise.all([
    db.keyRecord.findMany({
      where,
      orderBy: [{ status: "asc" }, { tag: "asc" }],
      take: 300,
      select: {
        id: true,
        tag: true,
        description: true,
        status: true,
        checkedOutAt: true,
        client: { select: { id: true, displayName: true } },
        property: { select: { line1: true, city: true } },
        holder: { select: { id: true, firstName: true, lastName: true } },
      },
    }),
    db.keyRecord.groupBy({ by: ["status"], where: { deletedAt: null }, _count: true }),
  ]);
  const overdue = await db.keyRecord.count({
    where: { deletedAt: null, status: "CHECKED_OUT", checkedOutAt: { lt: cutoff } },
  });
  return {
    rows,
    counts: { ...Object.fromEntries(counts.map((c) => [c.status, c._count])), overdue } as Record<
      string,
      number
    >,
  };
}

export async function keyDetail(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const k = await db.keyRecord.findFirst({
    where: { id, deletedAt: null },
    include: {
      client: { select: { id: true, displayName: true } },
      property: { select: { line1: true, city: true } },
      holder: { select: { id: true, firstName: true, lastName: true } },
      movements: {
        orderBy: { occurredAt: "desc" },
        include: { staff: { select: { firstName: true, lastName: true } } },
      },
    },
  });
  if (!k) return null;
  const recorders = await db.user.findMany({
    where: {
      id: { in: k.movements.map((m) => m.recordedById).filter((x): x is string => Boolean(x)) },
    },
    select: { id: true, name: true },
  });
  const jobs = await db.job.findMany({
    where: { id: { in: k.movements.map((m) => m.jobId).filter((x): x is string => Boolean(x)) } },
    select: { id: true, number: true },
  });
  return {
    ...k,
    movements: await Promise.all(
      k.movements.map(async (m) => ({
        ...m,
        recordedBy: recorders.find((r) => r.id === m.recordedById)?.name ?? null,
        job: jobs.find((j) => j.id === m.jobId) ?? null,
        signatureUrl: m.signatureKey ? await signedReadUrl(m.signatureKey, 600) : null,
      })),
    ),
  };
}

/** PNG data URL from the signature pad → private storage key. */
async function storeSignature(keyId: string, dataUrl: string): Promise<string | { error: string }> {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return { error: "Sign in the box first." };
  const bytes = new Uint8Array(Buffer.from(m[1]!, "base64"));
  if (bytes.length > MAX_SIGNATURE_BYTES || bytes.length < 200)
    return { error: "The signature couldn't be read. Clear it and sign again." };
  const check = checkUpload("photo", { size: bytes.length, bytes });
  if (!check.ok || check.contentType !== "image/png")
    return { error: "The signature couldn't be read." };
  const key = `keys/${keyId}/${randomUUID()}.png`;
  await putPrivateObject(key, bytes, "image/png");
  return key;
}

export const createKeySchema = z.object({
  propertyId: z.uuid({ message: "Choose the property" }),
  description: z.string().trim().max(120).optional(),
});

export async function createKey(
  user: Actor,
  raw: z.input<typeof createKeySchema>,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit")) return DENIED;
  const p = createKeySchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the key." };
  const prop = await db.property.findFirst({
    where: { id: p.data.propertyId, deletedAt: null },
    select: { id: true, clientId: true },
  });
  if (!prop) return { ok: false, error: "Property not found." };
  const k = await db.$transaction(async (tx) => {
    const tag = keyTag(await nextSequence(tx, "key"));
    return tx.keyRecord.create({
      data: {
        tag,
        clientId: prop.clientId,
        propertyId: prop.id,
        description: p.data.description || null,
        createdById: user.id,
        movements: { create: { type: "RECEIVED_FROM_CLIENT", recordedById: user.id } },
      },
    });
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "KeyRecord",
    entityId: k.id,
    after: { tag: k.tag, propertyId: prop.id },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return {
    ok: true,
    id: k.id,
    message: `Key ${k.tag} added. Write the tag on the key, not the address.`,
  };
}

export const keyMoveSchema = z.object({
  keyId: z.uuid(),
  action: z.enum(["out", "in", "return", "lost"]),
  staffId: z.union([z.uuid(), z.literal("")]).optional(),
  jobId: z.union([z.uuid(), z.literal("")]).optional(),
  signature: z.string().max(600_000).optional(),
  signedName: z.string().trim().max(120).optional(),
  note: z.string().trim().max(300).optional(),
});

/** Sign out (to a cleaner), sign in, return to the client, or report lost. */
export async function moveKey(
  user: Actor,
  raw: z.input<typeof keyMoveSchema>,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit")) return DENIED;
  const p = keyMoveSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the key." };
  const d = p.data;
  const now = ctx.now ?? new Date();
  const k = await db.keyRecord.findFirst({
    where: { id: d.keyId, deletedAt: null },
    include: { holder: { select: { id: true, userId: true, firstName: true } } },
  });
  if (!k) return { ok: false, error: "Key not found." };
  const needsSignature = d.action === "out" || d.action === "in";
  if (needsSignature && (!d.signature || !d.signedName))
    return { ok: false, error: "Have them sign and type their name." };
  if (d.action === "out" && k.status !== "IN_OFFICE")
    return {
      ok: false,
      error:
        k.status === "CHECKED_OUT"
          ? `${k.tag} is already out with ${k.holder?.firstName ?? "someone"}. Sign it in first.`
          : `${k.tag} isn't in the office.`,
    };
  if (d.action === "in" && k.status !== "CHECKED_OUT")
    return { ok: false, error: `${k.tag} isn't signed out.` };
  if ((d.action === "return" || d.action === "lost") && !d.note)
    return {
      ok: false,
      error: d.action === "lost" ? "Describe what happened." : "Add who received it.",
    };
  if (d.action === "return" && k.status === "CHECKED_OUT")
    return { ok: false, error: "Sign the key in before returning it to the client." };
  const staff =
    d.action === "out"
      ? d.staffId
        ? await db.staff.findFirst({
            where: { id: d.staffId, status: { in: ["ACTIVE", "ONBOARDING"] }, deletedAt: null },
            select: { id: true, userId: true, firstName: true },
          })
        : null
      : null;
  if (d.action === "out" && !staff) return { ok: false, error: "Choose who is taking the key." };
  if (d.jobId && !(await db.job.findFirst({ where: { id: d.jobId, propertyId: k.propertyId } })))
    return { ok: false, error: "That visit isn't at this key's property." };
  const signatureKey = needsSignature ? await storeSignature(k.id, d.signature!) : null;
  if (signatureKey && typeof signatureKey === "object")
    return { ok: false, error: signatureKey.error };

  const type = (
    {
      out: "CHECK_OUT",
      in: "CHECK_IN",
      return: "RETURNED_TO_CLIENT",
      lost: "REPORTED_LOST",
    } as const
  )[d.action];
  const status = (
    { out: "CHECKED_OUT", in: "IN_OFFICE", return: "RETURNED_TO_CLIENT", lost: "LOST" } as const
  )[d.action];
  const { count } = await db.keyRecord.updateMany({
    where: { id: k.id, status: k.status },
    data: {
      status,
      holderStaffId: d.action === "out" ? staff!.id : d.action === "lost" ? k.holderStaffId : null,
      checkedOutAt: d.action === "out" ? now : null,
      overdueAlertedAt: null,
    },
  });
  if (!count)
    return { ok: false, error: "The key changed while you were editing. Refresh and try again." };
  await db.keyMovement.create({
    data: {
      keyId: k.id,
      type,
      staffId: d.action === "out" ? staff!.id : (k.holderStaffId ?? null),
      jobId: d.jobId || null,
      note: d.note || null,
      signatureKey: (signatureKey as string | null) ?? null,
      signedName: d.signedName || null,
      occurredAt: now,
      recordedById: user.id,
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "KeyRecord",
    entityId: k.id,
    before: { status: k.status, holder: k.holderStaffId },
    after: { status, holder: staff?.id ?? null, movement: type },
    reason: d.note,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  if (d.action === "lost")
    await notifyStaff({
      permission: "inventory.edit",
      title: `Key ${k.tag} reported lost`,
      body: `${d.note} · tell the client and consider re-keying`,
    });
  const who = staff?.firstName ?? k.holder?.firstName ?? "";
  return {
    ok: true,
    message: {
      out: `${k.tag} signed out to ${who}`,
      in: `${k.tag} signed back in`,
      return: `${k.tag} returned to the client`,
      lost: `${k.tag} marked lost`,
    }[d.action],
  };
}

/** Worker (hourly): one alert per sign-out once a key has been out more than 24 h. */
export async function alertOverdueKeys(now = new Date()) {
  const due = await db.keyRecord.findMany({
    where: {
      deletedAt: null,
      status: "CHECKED_OUT",
      checkedOutAt: { lt: new Date(now.getTime() - KEY_OVERDUE_HOURS * 3_600_000) },
      overdueAlertedAt: null,
    },
    include: { holder: { select: { userId: true, firstName: true, lastName: true } } },
  });
  for (const k of due) {
    const { count } = await db.keyRecord.updateMany({
      where: { id: k.id, overdueAlertedAt: null },
      data: { overdueAlertedAt: now },
    });
    if (!count) continue;
    await notifyStaff({
      permission: "inventory.edit",
      title: `Key ${k.tag} out more than ${KEY_OVERDUE_HOURS} h`,
      body: k.holder ? `With ${k.holder.firstName} ${k.holder.lastName}` : "Holder unknown",
    });
    if (k.holder)
      await notifyUser(k.holder.userId, {
        title: `Please return key ${k.tag}`,
        body: `It's been out more than ${KEY_OVERDUE_HOURS} hours. Bring it back to the office.`,
        href: "/staff",
      });
  }
  return due.length;
}
