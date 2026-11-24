/**
 * Contacts (roles, portal access toggle, assigned locations) and properties/locations (address,
 * rooms, pets, access details write-only, checklist template, billing contact), plus the logged
 * reveal of encrypted access details (property.access.reveal + REVEAL audit entry).
 */
import "server-only";

import { z } from "zod";

import { findZone, fsaOf, normalizePostal } from "@/lib/postal";
import { can } from "@/server/auth/can";
import { decryptOptional, encryptOptional } from "@/server/crypto";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

import { DENIED, fieldErrors, isId, type Actor, type Ctx, type Result } from "./edit";

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);

export const contactSchema = z.object({
  firstName: z.string().trim().min(1, "Enter a first name").max(80),
  lastName: opt(80),
  title: opt(80),
  email: z
    .union([z.literal(""), z.email("Enter a valid email")])
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
  phone: opt(30),
  isPrimary: z.boolean().default(false),
  isBilling: z.boolean().default(false),
  /** none = no login; full = CLIENT (all locations, billing, quotes); location = CLIENT_CONTACT (assigned locations only) */
  portal: z.enum(["none", "full", "location"]).default("none"),
  propertyIds: z.array(z.uuid()).max(200).default([]),
});
export type ContactInput = z.input<typeof contactSchema>;

/** Create or update a contact; portal access creates/re-enables or suspends the login. */
export async function saveContact(
  user: Actor,
  clientId: string,
  contactId: string | null,
  raw: ContactInput,
  ctx: Ctx = {},
): Promise<Result<{ contactId: string }>> {
  if (!can(user, "clients.edit") || !isId(clientId) || (contactId && !isId(contactId)))
    return DENIED;
  const parsed = contactSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the contact details.",
      fieldErrors: fieldErrors(parsed.error),
    };
  const d = parsed.data;
  if (d.portal !== "none" && !d.email)
    return {
      ok: false,
      error: "Portal access needs an email address.",
      fieldErrors: { email: "Required for portal access" },
    };
  const client = await db.client.findFirst({
    where: { id: clientId, deletedAt: null },
    include: { properties: { where: { deletedAt: null }, select: { id: true } } },
  });
  if (!client) return { ok: false, error: "Client not found." };
  const ownProps = new Set(client.properties.map((p) => p.id));
  const propertyIds = d.propertyIds.filter((id) => ownProps.has(id));
  const existing = contactId
    ? await db.contact.findFirst({
        where: { id: contactId, clientId, deletedAt: null },
        include: { user: { include: { roles: { include: { role: true } } } } },
      })
    : null;
  if (contactId && !existing) return { ok: false, error: "Contact not found." };

  try {
    const saved = await db.$transaction(async (tx) => {
      if (d.isPrimary)
        await tx.contact.updateMany({
          where: { clientId, id: { not: contactId ?? undefined } },
          data: { isPrimary: false },
        });
      // Login: reuse the contact's user, or an existing user with this email that isn't linked elsewhere.
      let userId = existing?.userId ?? null;
      if (d.portal !== "none") {
        const roleKey = d.portal === "full" ? "CLIENT" : "CLIENT_CONTACT";
        const role = await tx.role.findUniqueOrThrow({ where: { key: roleKey } });
        if (!userId) {
          const other = await tx.user.findUnique({
            where: { email: d.email! },
            include: { contact: true, roles: { include: { role: true } } },
          });
          if (other?.contact)
            throw new ContactError("That email already signs in for another client.");
          if (other && other.roles.some((r) => !["CLIENT", "CLIENT_CONTACT"].includes(r.role.key)))
            throw new ContactError("That email belongs to a staff account.");
          userId =
            other?.id ??
            (
              await tx.user.create({
                data: {
                  email: d.email!,
                  name: [d.firstName, d.lastName].filter(Boolean).join(" "),
                  phone: d.phone,
                  status: "ACTIVE",
                },
              })
            ).id;
        }
        await tx.userRole.deleteMany({
          where: { userId, role: { key: { in: ["CLIENT", "CLIENT_CONTACT"] } } },
        });
        await tx.userRole.create({ data: { userId, roleId: role.id } });
        await tx.user.update({ where: { id: userId }, data: { status: "ACTIVE" } });
      } else if (userId) {
        // Turning access off suspends the login and ends its sessions; the contact keeps its history.
        await tx.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
        await tx.session.deleteMany({ where: { userId } });
      }
      const data = {
        firstName: d.firstName,
        lastName: d.lastName,
        title: d.title,
        email: d.email,
        phone: d.phone,
        isPrimary: d.isPrimary,
        isBilling: d.isBilling,
        userId,
        properties: { set: propertyIds.map((id) => ({ id })) },
      };
      const c = existing
        ? await tx.contact.update({ where: { id: existing.id }, data })
        : await tx.contact.create({
            data: {
              ...data,
              clientId,
              createdById: user.id,
              properties: { connect: propertyIds.map((id) => ({ id })) },
            },
          });
      await logAudit(
        {
          actor: { id: user.id },
          action: existing ? "UPDATE" : "CREATE",
          entity: "Contact",
          entityId: c.id,
          before: existing
            ? {
                portal: existing.user
                  ? existing.user.status === "ACTIVE"
                    ? existing.user.roles.map((r) => r.role.key).join(",")
                    : "suspended"
                  : "none",
                isPrimary: existing.isPrimary,
                isBilling: existing.isBilling,
              }
            : undefined,
          after: {
            clientId,
            portal: d.portal,
            isPrimary: d.isPrimary,
            isBilling: d.isBilling,
            propertyIds,
          },
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        tx,
      );
      return c;
    });
    return { ok: true, contactId: saved.id };
  } catch (err) {
    if (err instanceof ContactError)
      return { ok: false, error: err.message, fieldErrors: { email: err.message } };
    throw err;
  }
}

export async function removeContact(
  user: Actor,
  clientId: string,
  contactId: string,
  ctx: Ctx = {},
): Promise<Result> {
  if (!can(user, "clients.edit") || !isId(clientId) || !isId(contactId)) return DENIED;
  const c = await db.contact.findFirst({ where: { id: contactId, clientId, deletedAt: null } });
  if (!c) return { ok: false, error: "Contact not found." };
  if (c.isPrimary)
    return { ok: false, error: "Make another contact primary before removing this one." };
  await db.$transaction(async (tx) => {
    await tx.contact.update({
      where: { id: c.id },
      data: { deletedAt: new Date(), properties: { set: [] } },
    });
    await tx.property.updateMany({
      where: { billingContactId: c.id },
      data: { billingContactId: null },
    });
    if (c.userId) {
      await tx.user.update({ where: { id: c.userId }, data: { status: "SUSPENDED" } });
      await tx.session.deleteMany({ where: { userId: c.userId } });
    }
  });
  await logAudit({
    actor: { id: user.id },
    action: "DELETE",
    entity: "Contact",
    entityId: c.id,
    after: { clientId },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

const CLEAR = "__clear__";
const secret = (v: string | undefined, context: string) =>
  !v ? undefined : v === CLEAR ? null : encryptOptional(v, context);

export const propertySchema = z.object({
  label: opt(80),
  line1: z.string().trim().min(3, "Enter the street address").max(200),
  line2: opt(100),
  city: z.string().trim().min(2, "Enter the city").max(80),
  postalCode: z
    .string()
    .trim()
    .refine((v) => normalizePostal(v) !== null, "Enter a valid postal code"),
  type: z.enum([
    "HOUSE",
    "TOWNHOUSE",
    "CONDO",
    "APARTMENT",
    "OFFICE",
    "RETAIL",
    "CLINIC",
    "COMMERCIAL",
    "OTHER",
  ]),
  sqft: z.coerce
    .number()
    .int()
    .min(0)
    .max(500_000)
    .optional()
    .transform((v) => v || null),
  bedrooms: z.coerce.number().int().min(0).max(20).default(0),
  bathrooms: z.coerce.number().int().min(0).max(20).default(0),
  hasPets: z.boolean().default(false),
  petNotes: opt(500),
  parkingNotes: opt(500),
  hazards: opt(500),
  entryMethod: z.enum(["HOME", "KEY", "LOCKBOX", "CONCIERGE", "DOOR_CODE", "OTHER"]),
  /** Write-only: blank keeps the stored value, "__clear__" removes it */
  accessCode: z.string().max(60).optional(),
  alarmCode: z.string().max(60).optional(),
  accessNotes: z.string().max(1000).optional(),
  checklistTemplateId: z
    .union([z.literal(""), z.uuid()])
    .optional()
    .transform((v) => v || null),
  billingContactId: z
    .union([z.literal(""), z.uuid()])
    .optional()
    .transform((v) => v || null),
});
export type PropertyAdminInput = z.input<typeof propertySchema>;

export async function saveProperty(
  user: Actor,
  clientId: string,
  propertyId: string | null,
  raw: PropertyAdminInput,
  ctx: Ctx = {},
): Promise<Result<{ propertyId: string }>> {
  if (!can(user, "clients.edit") || !isId(clientId) || (propertyId && !isId(propertyId)))
    return DENIED;
  const parsed = propertySchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the property details.",
      fieldErrors: fieldErrors(parsed.error),
    };
  const { accessCode, alarmCode, accessNotes, ...d } = parsed.data;
  const existing = propertyId
    ? await db.property.findFirst({ where: { id: propertyId, clientId, deletedAt: null } })
    : null;
  if (propertyId && !existing) return { ok: false, error: "Property not found." };
  if (
    d.billingContactId &&
    !(await db.contact.findFirst({
      where: { id: d.billingContactId, clientId, deletedAt: null },
      select: { id: true },
    }))
  )
    return { ok: false, error: "Choose one of this client's contacts as billing contact." };
  const postalCode = normalizePostal(d.postalCode)!;
  const zones = await db.serviceZone.findMany({
    where: { active: true, deletedAt: null },
    select: { id: true, fsaPrefixes: true, active: true },
  });
  const data = {
    ...d,
    postalCode,
    fsa: fsaOf(postalCode)!,
    zoneId: findZone(postalCode, zones)?.id ?? null,
    accessCodeEnc: secret(accessCode, "Property.accessCode"),
    alarmCodeEnc: secret(alarmCode, "Property.alarmCode"),
    accessNotesEnc: secret(accessNotes, "Property.accessNotes"),
  };
  const saved = existing
    ? await db.property.update({ where: { id: existing.id }, data })
    : await db.property.create({ data: { ...data, clientId, createdById: user.id } });
  // Never log secrets: only whether each one changed.
  await logAudit({
    actor: { id: user.id },
    action: existing ? "UPDATE" : "CREATE",
    entity: "Property",
    entityId: saved.id,
    after: {
      clientId,
      line1: d.line1,
      postalCode,
      checklistTemplateId: d.checklistTemplateId,
      billingContactId: d.billingContactId,
      accessCodeChanged: accessCode !== undefined && accessCode !== "",
      alarmCodeChanged: alarmCode !== undefined && alarmCode !== "",
      accessNotesChanged: accessNotes !== undefined && accessNotes !== "",
    },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, propertyId: saved.id };
}

/** Decrypt a property's access details for an authorised office user, with a REVEAL audit entry. */
export async function revealAccess(
  user: Actor,
  propertyId: string,
  ctx: Ctx = {},
): Promise<
  Result<{ accessCode: string | null; alarmCode: string | null; accessNotes: string | null }>
> {
  if (!can(user, "property.access.reveal") || !can(user, "clients.view") || !isId(propertyId))
    return { ok: false, error: "You don't have permission to reveal access details." };
  const p = await db.property.findFirst({
    where: { id: propertyId, deletedAt: null },
    select: {
      id: true,
      clientId: true,
      accessCodeEnc: true,
      alarmCodeEnc: true,
      accessNotesEnc: true,
    },
  });
  if (!p) return { ok: false, error: "Property not found." };
  const fields = ["accessCode", "alarmCode", "accessNotes"].filter(
    (f) => p[`${f}Enc` as "accessCodeEnc"],
  );
  await logAudit({
    actor: { id: user.id },
    action: "REVEAL",
    entity: "Property",
    entityId: p.id,
    after: { clientId: p.clientId, fields },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return {
    ok: true,
    accessCode: decryptOptional(p.accessCodeEnc, "Property.accessCode"),
    alarmCode: decryptOptional(p.alarmCodeEnc, "Property.alarmCode"),
    accessNotes: decryptOptional(p.accessNotesEnc, "Property.accessNotes"),
  };
}

class ContactError extends Error {}
