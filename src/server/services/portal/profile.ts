/** Portal profile: contact details, per-channel notification choices, password, PIPEDA requests. */
import "server-only";

import { z } from "zod";

import { db } from "@/server/db";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { logAudit } from "@/server/services/audit";
import { notifyOffice } from "@/server/services/leads";

import type { PortalScope } from "./scope-where";

type Ctx = { ip?: string | null; userAgent?: string | null };

/** Event → channels the client can choose. Marketing choices are CASL consents (recorded). */
export const NOTIFICATION_MATRIX = [
  { key: "reminders", label: "Visit reminders (48 h and 24 h before)", channels: ["email", "sms"] },
  { key: "onTheWay", label: "Team on the way", channels: ["sms"] },
  { key: "changes", label: "Schedule changes", channels: ["email", "sms"] },
  { key: "receipts", label: "Invoices and receipts", channels: ["email"] },
  { key: "marketing", label: "Offers and cleaning tips", channels: ["email", "sms"] },
] as const;
export type NotificationPrefs = Record<string, Partial<Record<"email" | "sms", boolean>>>;

export function defaultPrefs(contact: {
  notifyEmail: boolean;
  notifySms: boolean;
}): NotificationPrefs {
  return Object.fromEntries(
    NOTIFICATION_MATRIX.map((row) => [
      row.key,
      Object.fromEntries(
        row.channels.map((c) => [
          c,
          row.key === "marketing" ? false : c === "email" ? contact.notifyEmail : contact.notifySms,
        ]),
      ),
    ]),
  );
}

export async function getProfile(scope: PortalScope) {
  const [contact, user, consents, requests] = await Promise.all([
    db.contact.findUniqueOrThrow({ where: { id: scope.contactId } }),
    db.user.findUniqueOrThrow({
      where: { id: scope.userId },
      select: { email: true, passwordHash: true },
    }),
    db.consentRecord.findMany({
      where: { clientId: scope.clientId, type: { in: ["MARKETING_EMAIL", "MARKETING_SMS"] } },
      orderBy: { occurredAt: "desc" },
    }),
    db.privacyRequest.findMany({
      where: { userId: scope.userId },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);
  const prefs = {
    ...defaultPrefs(contact),
    ...((contact.notificationPrefs as NotificationPrefs | null) ?? {}),
  };
  // The latest consent record wins for marketing (CASL).
  const latest = (type: "MARKETING_EMAIL" | "MARKETING_SMS") =>
    consents.find((c) => c.type === type)?.action === "GRANTED";
  prefs.marketing = { email: latest("MARKETING_EMAIL"), sms: latest("MARKETING_SMS") };
  return { contact, email: user.email, hasPassword: Boolean(user.passwordHash), prefs, requests };
}

export const contactSchema = z.object({
  firstName: z.string().trim().min(1, "Enter your first name").max(60),
  lastName: z.string().trim().max(60).optional().default(""),
  phone: z
    .string()
    .trim()
    .refine(
      (v) => !v || [10, 11].includes(v.replace(/\D/g, "").length),
      "Enter a 10-digit phone number",
    ),
});

export async function updateContact(
  scope: PortalScope,
  raw: z.input<typeof contactSchema>,
  ctx: Ctx = {},
) {
  const parsed = contactSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false as const,
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  const d = parsed.data;
  const before = await db.contact.findUniqueOrThrow({
    where: { id: scope.contactId },
    select: { firstName: true, lastName: true, phone: true },
  });
  await db.$transaction([
    db.contact.update({
      where: { id: scope.contactId },
      data: { firstName: d.firstName, lastName: d.lastName || null, phone: d.phone || null },
    }),
    db.user.update({
      where: { id: scope.userId },
      data: { name: `${d.firstName} ${d.lastName}`.trim(), phone: d.phone || null },
    }),
  ]);
  await logAudit({
    actor: { id: scope.userId },
    action: "UPDATE",
    entity: "Contact",
    entityId: scope.contactId,
    before,
    after: { firstName: d.firstName, lastName: d.lastName, phone: d.phone },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const };
}

export async function updateNotificationPrefs(
  scope: PortalScope,
  prefs: NotificationPrefs,
  ctx: Ctx = {},
) {
  const clean: NotificationPrefs = {};
  for (const row of NOTIFICATION_MATRIX)
    clean[row.key] = Object.fromEntries(row.channels.map((c) => [c, prefs[row.key]?.[c] === true]));
  const current = await getProfile(scope);
  const anyEmail = Object.entries(clean).some(([k, v]) => k !== "marketing" && v.email);
  const anySms = Object.entries(clean).some(([k, v]) => k !== "marketing" && v.sms);
  await db.contact.update({
    where: { id: scope.contactId },
    data: { notificationPrefs: clean, notifyEmail: anyEmail, notifySms: anySms },
  });

  const consentRows = (["email", "sms"] as const)
    .filter((c) => Boolean(current.prefs.marketing?.[c]) !== Boolean(clean.marketing?.[c]))
    .map((c) => ({
      type: c === "email" ? ("MARKETING_EMAIL" as const) : ("MARKETING_SMS" as const),
      action: clean.marketing?.[c] ? ("GRANTED" as const) : ("WITHDRAWN" as const),
      userId: scope.userId,
      clientId: scope.clientId,
      contactId: scope.contactId,
      email: current.email,
      phone: current.contact.phone,
      source: "portal-profile",
      wording:
        c === "email"
          ? "Email me occasional offers and cleaning tips."
          : "Text me occasional offers.",
      ipAddress: ctx.ip ?? null,
      userAgent: ctx.userAgent?.slice(0, 500) ?? null,
    }));
  if (consentRows.length) await db.consentRecord.createMany({ data: consentRows });
  const emailChange = consentRows.find((r) => r.type === "MARKETING_EMAIL");
  if (emailChange && current.email) {
    const granted = emailChange.action === "GRANTED";
    await db.contact.updateMany({
      where: {
        OR: [{ id: scope.contactId }, { email: { equals: current.email, mode: "insensitive" } }],
      },
      data: { marketingEmail: granted, marketingEmailAt: new Date() },
    });
    if (!granted)
      await (
        await import("@/server/services/marketing/audience-sync")
      )
        .pushUnsubscribe(current.email)
        .catch(() => undefined);
  }
  await logAudit({
    actor: { id: scope.userId },
    action: "UPDATE",
    entity: "Contact",
    entityId: scope.contactId,
    after: { notificationPrefs: clean },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const };
}

export const passwordSchema = z
  .object({
    current: z.string().max(200).optional().default(""),
    next: z.string().min(12, "Use at least 12 characters").max(200),
    confirm: z.string(),
  })
  .refine((v) => v.next === v.confirm, { path: ["confirm"], message: "Passwords don't match" });

export async function changePassword(
  scope: PortalScope,
  raw: z.input<typeof passwordSchema>,
  ctx: Ctx = {},
) {
  const parsed = passwordSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false as const,
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  const user = await db.user.findUniqueOrThrow({
    where: { id: scope.userId },
    select: { passwordHash: true },
  });
  // Magic-link-only accounts can set a first password without one.
  if (user.passwordHash && !(await verifyPassword(parsed.data.current, user.passwordHash)))
    return { ok: false as const, fieldErrors: { current: "That's not your current password" } };
  await db.$transaction([
    db.user.update({
      where: { id: scope.userId },
      data: { passwordHash: await hashPassword(parsed.data.next) },
    }),
    // Sign out other devices; the current session row is kept by the caller's cookie.
    db.passwordResetToken.deleteMany({ where: { userId: scope.userId } }),
  ]);
  await logAudit({
    actor: { id: scope.userId },
    action: "PASSWORD_CHANGED",
    entity: "User",
    entityId: scope.userId,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const };
}

export const PIPEDA_DAYS = 30;

export async function requestPrivacyAction(
  scope: PortalScope,
  type: "EXPORT" | "DELETION",
  details: string | undefined,
  ctx: Ctx = {},
) {
  const open = await db.privacyRequest.findFirst({
    where: { userId: scope.userId, type, status: { in: ["OPEN", "IN_PROGRESS"] } },
  });
  if (open) return { ok: true as const, number: open.number, existing: true };
  const user = await db.user.findUniqueOrThrow({
    where: { id: scope.userId },
    select: { email: true },
  });
  const req = await db.privacyRequest.create({
    data: {
      type,
      userId: scope.userId,
      clientId: scope.clientId,
      email: user.email,
      details: details?.trim().slice(0, 1000) || null,
      dueAt: new Date(Date.now() + PIPEDA_DAYS * 86_400_000),
      ipAddress: ctx.ip ?? null,
    },
  });
  await logAudit({
    actor: { id: scope.userId },
    action: "CREATE",
    entity: "PrivacyRequest",
    entityId: req.id,
    after: { type },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  await notifyOffice(
    `PIPEDA ${type === "EXPORT" ? "data export" : "account deletion"} request P-${req.number}`,
    [
      `From ${user.email}.`,
      `Respond by ${req.dueAt.toISOString().slice(0, 10)} (30 days).`,
      details ?? "",
    ],
    { permission: "settings.manage", entity: { type: "PrivacyRequest", id: req.id } },
  );
  return { ok: true as const, number: req.number, existing: false };
}
