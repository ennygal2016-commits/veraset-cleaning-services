/**
 * HR: staff documents (upload, verify, expiry reminders at 30 and 7 days, bulk "Send reminders"),
 * the hiring pipeline (fed by /careers; hiring activates the login, sends a set-password email,
 * assigns an employee number and starts onboarding), and on/offboarding checklists with real
 * side effects (deactivate the login, remove future visits).
 */
import "server-only";

import { randomUUID } from "node:crypto";

import type { HiringStage, Prisma, StaffDocumentType } from "@prisma/client";
import { z } from "zod";

import { env } from "@/env";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import {
  ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  attachmentContentOk,
} from "@/server/integrations/attachments";
import { sendEmail } from "@/server/integrations/email";
import { putPrivateObject } from "@/server/integrations/storage";
import { logAudit } from "@/server/services/audit";
import { requestPasswordReset } from "@/server/services/auth";
import { notifyStaff } from "@/server/services/notifications";
import { notifyDocumentExpiring } from "@/server/services/notify/office-events";
import { addDaysYmd, torontoYmd } from "@/server/services/pricing-time";

import type { StaffResult } from "./time";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
const isId = (v: string) => z.uuid().safeParse(v).success;
const DENIED = { ok: false as const, error: "You don't have permission to change staff records." };
const DOC_TYPES = [
  "POLICE_CHECK",
  "WHMIS",
  "CONTRACT",
  "INSURANCE",
  "DRIVERS_LICENCE",
  "RESUME",
  "OTHER",
] as const;
export const DOC_LABEL: Record<string, string> = {
  POLICE_CHECK: "Police check",
  WHMIS: "WHMIS",
  CONTRACT: "Contract",
  INSURANCE: "Insurance",
  DRIVERS_LICENCE: "Driver's licence",
  RESUME: "Résumé",
  OTHER: "Other",
};

// ── Documents ──
export const documentSchema = z.object({
  type: z.enum(DOC_TYPES),
  name: z.string().trim().min(2, "Name the document").max(120),
  issuedOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
  expiresOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
});

export async function uploadDocument(
  user: Actor,
  staffId: string,
  raw: z.input<typeof documentSchema>,
  file: { name: string; type: string; bytes: Uint8Array } | null,
  ctx: Ctx = {},
): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !isId(staffId)) return DENIED;
  const parsed = documentSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the document." };
  const d = parsed.data;
  if (d.expiresOn && d.issuedOn && d.expiresOn < d.issuedOn)
    return { ok: false, error: "The expiry date is before the issue date." };
  let storageKey: string | null = null;
  if (file && file.bytes.byteLength) {
    const ext = ATTACHMENT_TYPES[file.type];
    if (!ext || !["pdf", "jpg", "png", "webp", "docx"].includes(ext))
      return { ok: false, error: "Upload a PDF, image or Word file." };
    if (file.bytes.byteLength > MAX_ATTACHMENT_BYTES)
      return { ok: false, error: "Files must be 10 MB or smaller." };
    if (!attachmentContentOk(file.type, file.bytes))
      return { ok: false, error: "That file's contents don't match its type." };
    storageKey = `staff/${staffId}/${randomUUID()}.${ext}`;
    await putPrivateObject(storageKey, file.bytes, file.type);
  }
  const doc = await db.staffDocument.create({
    data: {
      staffId,
      type: d.type as StaffDocumentType,
      name: d.name,
      storageKey,
      issuedOn: d.issuedOn ? new Date(`${d.issuedOn}T00:00:00Z`) : null,
      expiresOn: d.expiresOn ? new Date(`${d.expiresOn}T00:00:00Z`) : null,
      createdById: user.id,
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "StaffDocument",
    entityId: doc.id,
    after: { staffId, type: d.type, expiresOn: d.expiresOn || null, file: Boolean(storageKey) },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function verifyDocument(
  user: Actor,
  docId: string,
  ctx: Ctx = {},
): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !isId(docId)) return DENIED;
  const { count } = await db.staffDocument.updateMany({
    where: { id: docId, deletedAt: null },
    data: { verifiedById: user.id, verifiedAt: ctx.now ?? new Date() },
  });
  if (!count) return { ok: false, error: "Document not found." };
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "StaffDocument",
    entityId: docId,
    after: { verified: true },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function deleteDocument(
  user: Actor,
  docId: string,
  ctx: Ctx = {},
): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !isId(docId)) return DENIED;
  const { count } = await db.staffDocument.updateMany({
    where: { id: docId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  if (!count) return { ok: false, error: "Document not found." };
  await logAudit({
    actor: { id: user.id },
    action: "DELETE",
    entity: "StaffDocument",
    entityId: docId,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

/** Pure: which reminder (if any) is due for a document today. */
export function reminderDue(
  d: { expiresOn: Date | null; reminded30At: Date | null; reminded7At: Date | null },
  today: string,
): "30" | "7" | null {
  if (!d.expiresOn) return null;
  const e = d.expiresOn.toISOString().slice(0, 10);
  if (e < today) return null; // expired: shown as an alert, not reminded again
  if (e <= addDaysYmd(today, 7) && !d.reminded7At) return "7";
  if (e <= addDaysYmd(today, 30) && !d.reminded30At && !d.reminded7At) return "30";
  return null;
}

/**
 * Expiry reminders. Worker (daily): each document gets the 30-day and the 7-day reminder once.
 * Office "Send reminders" (force): remind now for the given documents (or every expiring one).
 */
export async function sendDocumentReminders(
  opts: { now?: Date; force?: { docIds?: string[]; actorId: string } } = {},
) {
  const now = opts.now ?? new Date();
  const today = torontoYmd(now);
  const docs = await db.staffDocument.findMany({
    where: {
      deletedAt: null,
      expiresOn: {
        gte: new Date(`${today}T00:00:00Z`),
        lte: new Date(`${addDaysYmd(today, 30)}T00:00:00Z`),
      },
      staff: { status: { in: ["ACTIVE", "ONBOARDING", "ON_LEAVE"] }, deletedAt: null },
      ...(opts.force?.docIds ? { id: { in: opts.force.docIds.filter(isId) } } : {}),
    },
    include: {
      staff: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          userId: true,
          user: { select: { email: true } },
        },
      },
    },
  });
  let sent = 0;
  for (const d of docs) {
    const due = opts.force
      ? d.expiresOn!.toISOString().slice(0, 10) <= addDaysYmd(today, 7)
        ? "7"
        : "30"
      : reminderDue(d, today);
    if (!due) continue;
    const exp = d.expiresOn!.toISOString().slice(0, 10);
    const label = `${DOC_LABEL[d.type] ?? d.type}${d.name && d.name !== DOC_LABEL[d.type] ? ` (${d.name})` : ""}`;
    // Staff email + office email through the notification engine (templates: staff./office.document_expiring).
    await notifyDocumentExpiring({
      id: d.id,
      staffId: d.staff.id,
      staffName: `${d.staff.firstName} ${d.staff.lastName}`,
      name: label,
      expiresOn: exp,
      step: opts.force ? `manual-${now.getTime()}` : due,
    });
    await db.staffDocument.update({
      where: { id: d.id },
      data: due === "7" ? { reminded7At: now } : { reminded30At: now },
    });
    sent++;
  }
  if (sent && !opts.force)
    await notifyStaff({
      permission: "staff.edit",
      title: `${sent} document expiry reminder${sent === 1 ? "" : "s"} sent`,
      body: "Expiring documents are listed on the dashboard.",
    });
  if (opts.force)
    await logAudit({
      actor: { id: opts.force.actorId },
      action: "UPDATE",
      entity: "StaffDocument",
      after: { remindersSent: sent },
    });
  return sent;
}

// ── Hiring ──
export const HIRING_STAGES = [
  "APPLIED",
  "PHONE_SCREEN",
  "INTERVIEW",
  "BACKGROUND_CHECK",
  "TRIAL_SHIFT",
  "HIRED",
  "REJECTED",
] as const;
export const STAGE_LABEL: Record<string, string> = {
  APPLIED: "Applied",
  PHONE_SCREEN: "Phone screen",
  INTERVIEW: "Interview",
  BACKGROUND_CHECK: "Background check",
  TRIAL_SHIFT: "Trial shift",
  HIRED: "Hired",
  REJECTED: "Rejected",
};
const LEAD_FOR_STAGE: Record<
  string,
  "NEW" | "CONTACTED" | "WALKTHROUGH_BOOKED" | "QUOTE_SENT" | "WON" | "LOST"
> = {
  APPLIED: "NEW",
  PHONE_SCREEN: "CONTACTED",
  INTERVIEW: "WALKTHROUGH_BOOKED",
  BACKGROUND_CHECK: "QUOTE_SENT",
  TRIAL_SHIFT: "QUOTE_SENT",
  HIRED: "WON",
  REJECTED: "LOST",
};

export async function hiringBoard(now = new Date()) {
  const since = new Date(now.getTime() - 60 * 86_400_000);
  const rows = await db.staff.findMany({
    where: {
      deletedAt: null,
      hiringStage: { not: null },
      OR: [{ hiringStage: { notIn: ["HIRED", "REJECTED"] } }, { updatedAt: { gte: since } }],
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      hiringStage: true,
      status: true,
      createdAt: true,
      hasVehicle: true,
      languages: true,
      application: true,
      user: { select: { email: true } },
      documents: { where: { deletedAt: null }, select: { type: true } },
    },
  });
  return HIRING_STAGES.map((stage) => ({
    stage,
    label: STAGE_LABEL[stage]!,
    people: rows.filter((r) => r.hiringStage === stage),
  }));
}

export const ONBOARDING = [
  ["contract", "Employment contract e-signed"],
  ["payroll", "SIN and bank details collected"],
  ["police", "Police check on file"],
  ["whmis", "WHMIS training completed"],
  ["training-safety", "Training: safety, chemicals and PPE"],
  ["training-app", "Training: staff app, check-in and checklists"],
  ["kit", "Kit issued (uniform, caddy, supplies)"],
  ["shadow", "Shadow shift with a team lead"],
] as const;
export const OFFBOARDING = [
  ["login", "Deactivate login and sign out of all devices"],
  ["schedule", "Remove from future visits"],
  ["keys", "Recover client keys"],
  ["equipment", "Recover equipment"],
  ["final-pay", "Final pay and record of employment"],
  ["exit", "Exit notes recorded"],
] as const;

export async function moveApplicant(
  user: Actor,
  staffId: string,
  stage: HiringStage,
  reason: string | null,
  ctx: Ctx = {},
): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !isId(staffId)) return DENIED;
  if (!(HIRING_STAGES as readonly string[]).includes(stage))
    return { ok: false, error: "Unknown stage." };
  const s = await db.staff.findFirst({
    where: { id: staffId, deletedAt: null },
    include: { user: true },
  });
  if (!s?.hiringStage) return { ok: false, error: "Applicant not found." };
  if (s.hiringStage === "HIRED")
    return { ok: false, error: "Already hired — manage them from their profile." };
  if (stage === "REJECTED" && !reason?.trim())
    return { ok: false, error: "Give a reason for rejecting." };
  if (stage === "HIRED") return hire(user, staffId, ctx);
  await db.$transaction(async (tx) => {
    await tx.staff.update({
      where: { id: staffId },
      data: { hiringStage: stage, ...(stage === "REJECTED" ? { status: "OFFBOARDED" } : {}) },
    });
    await tx.lead.updateMany({
      where: { staffId, pipeline: "HIRING" },
      data: {
        status: LEAD_FOR_STAGE[stage],
        ...(stage === "REJECTED" ? { lostReason: reason } : {}),
      },
    });
    await logAudit(
      {
        actor: { id: user.id },
        action: "UPDATE",
        entity: "Staff",
        entityId: staffId,
        before: { hiringStage: s.hiringStage },
        after: { hiringStage: stage },
        reason: reason ?? undefined,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  return { ok: true };
}

/** Hire: CLEANER role, ACTIVE login + set-password email, employee number, ONBOARDING checklist. */
export async function hire(user: Actor, staffId: string, ctx: Ctx = {}): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !isId(staffId)) return DENIED;
  const s = await db.staff.findFirst({
    where: { id: staffId, deletedAt: null },
    include: { user: { include: { roles: { include: { role: true } } } } },
  });
  if (!s) return { ok: false, error: "Applicant not found." };
  if (s.user.roles.some((r) => !["CLEANER", "TEAM_LEAD"].includes(r.role.key)))
    return {
      ok: false,
      error:
        "This person already has an office or client login; give them the cleaner role from Settings instead.",
    };
  const now = ctx.now ?? new Date();
  await db.$transaction(async (tx) => {
    const role = await tx.role.findUniqueOrThrow({ where: { key: "CLEANER" } });
    await tx.userRole.upsert({
      where: { userId_roleId: { userId: s.userId, roleId: role.id } },
      create: { userId: s.userId, roleId: role.id },
      update: {},
    });
    await tx.user.update({ where: { id: s.userId }, data: { status: "ACTIVE", deletedAt: null } });
    // Numeric max (text sort would put "E-108" above "E-1050"); serialised so two hires can't collide.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('staff-employee-number'))`;
    const [{ max }] = await tx.$queryRaw<
      { max: number | null }[]
    >`SELECT max(substring("employeeNumber" from 3)::int) AS max FROM "Staff" WHERE "employeeNumber" ~ '^E-[0-9]+$'`;
    const next = `E-${(max ?? 1000) + 1}`;
    const defaultRule =
      s.defaultPayRuleId ??
      (
        await tx.payRule.findFirst({
          where: { staffId: null, type: "HOURLY", deletedAt: null },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        })
      )?.id ??
      null;
    await tx.staff.update({
      where: { id: staffId },
      data: {
        hiringStage: "HIRED",
        status: "ONBOARDING",
        hireDate: new Date(`${torontoYmd(now)}T00:00:00Z`),
        employeeNumber: s.employeeNumber ?? next,
        defaultPayRuleId: defaultRule,
      },
    });
    await tx.staffChecklistItem.createMany({
      data: ONBOARDING.map(([key, label], i) => ({
        staffId,
        list: "ONBOARDING",
        key,
        label,
        sortOrder: i,
      })),
      skipDuplicates: true,
    });
    await tx.lead.updateMany({
      where: { staffId, pipeline: "HIRING" },
      data: { status: "WON", convertedAt: now },
    });
    await logAudit(
      {
        actor: { id: user.id },
        action: "UPDATE",
        entity: "Staff",
        entityId: staffId,
        before: { hiringStage: s.hiringStage, status: s.status },
        after: { hiringStage: "HIRED", status: "ONBOARDING", role: "CLEANER" },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  await sendEmail({
    to: s.user.email,
    subject: "Welcome to Brightnest!",
    tag: "staff-welcome",
    text: `Hi ${s.firstName},\n\nWelcome to the team! We've created your Brightnest staff account (${s.user.email}). You'll get a separate email to set your password, then you can open the staff app at ${new URL("/staff", env.NEXT_PUBLIC_APP_URL)} on your phone.\n\nSee you soon!`,
    html: `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">Hi ${s.firstName.replace(/[<>&"]/g, "")},<br><br>Welcome to the team! We've created your Brightnest staff account (${s.user.email}). You'll get a separate email to set your password, then you can open the staff app on your phone.<br><br>See you soon!</p>`,
  }).catch((e: Error) => console.error("[hire] welcome", e.message));
  await requestPasswordReset(
    s.user.email,
    { ip: ctx.ip ?? "office", userAgent: ctx.userAgent ?? null },
    env.NEXT_PUBLIC_APP_URL,
  ).catch((e: Error) => console.error("[hire] set-password", e.message));
  return { ok: true };
}

// ── Checklists ──
export async function startOffboarding(
  user: Actor,
  staffId: string,
  lastDay: string,
  reason: string,
  ctx: Ctx = {},
): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !isId(staffId) || !/^\d{4}-\d{2}-\d{2}$/.test(lastDay))
    return DENIED;
  if (reason.trim().length < 3) return { ok: false, error: "Give a reason." };
  const s = await db.staff.findFirst({ where: { id: staffId, deletedAt: null } });
  if (!s) return { ok: false, error: "Staff member not found." };
  await db.$transaction(async (tx) => {
    await tx.staff.update({
      where: { id: staffId },
      data: { terminationDate: new Date(`${lastDay}T00:00:00Z`) },
    });
    await tx.staffChecklistItem.createMany({
      data: OFFBOARDING.map(([key, label], i) => ({
        staffId,
        list: "OFFBOARDING",
        key,
        label,
        sortOrder: i,
      })),
      skipDuplicates: true,
    });
    await logAudit(
      {
        actor: { id: user.id },
        action: "UPDATE",
        entity: "Staff",
        entityId: staffId,
        after: { offboarding: true, lastDay },
        reason,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  return { ok: true };
}

/** Tick a step. Some offboarding steps act: "login" deactivates the account; "schedule" drafts removal from future visits. */
export async function toggleChecklist(
  user: Actor,
  itemId: string,
  done: boolean,
  ctx: Ctx = {},
): Promise<StaffResult<{ completed?: "ONBOARDING" | "OFFBOARDING" }>> {
  if (!can(user, "staff.edit") || !isId(itemId)) return DENIED;
  const item = await db.staffChecklistItem.findUnique({
    where: { id: itemId },
    include: {
      staff: {
        include: {
          keysHeld: { where: { deletedAt: null, status: "CHECKED_OUT" } },
          equipmentHeld: { where: { deletedAt: null } },
        },
      },
    },
  });
  if (!item) return { ok: false, error: "Checklist item not found." };
  const now = ctx.now ?? new Date();
  if (done && item.list === "OFFBOARDING") {
    if (item.key === "keys" && item.staff.keysHeld.length)
      return {
        ok: false,
        error: `Still holding ${item.staff.keysHeld.length} key(s): ${item.staff.keysHeld.map((k) => k.tag).join(", ")}. Check them in under Inventory first.`,
      };
    if (item.key === "equipment" && item.staff.equipmentHeld.length)
      return {
        ok: false,
        error: `Still holding equipment: ${item.staff.equipmentHeld.map((e) => e.name).join(", ")}.`,
      };
  }
  let completed: "ONBOARDING" | "OFFBOARDING" | undefined;
  await db.$transaction(async (tx) => {
    await tx.staffChecklistItem.update({
      where: { id: itemId },
      data: done ? { doneAt: now, doneById: user.id } : { doneAt: null, doneById: null },
    });
    if (done && item.list === "OFFBOARDING" && item.key === "login") {
      await tx.user.update({ where: { id: item.staff.userId }, data: { status: "DEACTIVATED" } });
      await tx.session.deleteMany({ where: { userId: item.staff.userId } });
    }
    if (done && item.list === "OFFBOARDING" && item.key === "schedule") {
      const future: Prisma.AssignmentWhereInput = {
        staffId: item.staffId,
        job: { windowStart: { gt: now }, status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED"] } },
      };
      await tx.assignment.deleteMany({ where: { ...future, draft: "ADD", publishedAt: null } });
      await tx.assignment.updateMany({
        where: { ...future, draft: null },
        data: { draft: "REMOVE" },
      });
    }
    const open = await tx.staffChecklistItem.count({
      where: { staffId: item.staffId, list: item.list, doneAt: null },
    });
    if (done && !open) {
      completed = item.list;
      await tx.staff.update({
        where: { id: item.staffId },
        data: item.list === "ONBOARDING" ? { status: "ACTIVE" } : { status: "OFFBOARDED" },
      });
    }
    await logAudit(
      {
        actor: { id: user.id },
        action: "UPDATE",
        entity: "StaffChecklistItem",
        entityId: itemId,
        after: {
          staffId: item.staffId,
          list: item.list,
          key: item.key,
          done,
          completed: completed ?? null,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  return { ok: true, completed };
}
