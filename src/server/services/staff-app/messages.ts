/**
 * Office ⇄ cleaner chat (one thread per staff member) and office announcements. Cleaners get a
 * push for office replies and new announcements; the office gets a bell notification for new
 * cleaner messages. Client contact details never appear here.
 */
import "server-only";

import { z } from "zod";

import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { sendPush } from "@/server/integrations/push";
import { logAudit } from "@/server/services/audit";
import { notifyStaff, notifyUser } from "@/server/services/notifications";
import { addDaysYmd, torontoMinuteToUtc } from "@/server/services/pricing-time";
import type { StaffResult } from "@/server/services/staff/time";

type Actor = Pick<AuthUser, "id" | "permissions">;
const isId = (v: string) => z.uuid().safeParse(v).success;
const bodySchema = z.string().trim().min(1, "Write a message.").max(2000);

// ── Cleaner side ──
export async function myThread(userId: string) {
  const staff = await db.staff.findUnique({
    where: { userId },
    select: { id: true, teams: { select: { isLead: true } } },
  });
  if (!staff) return null;
  const now = new Date();
  const [messages, announcements] = await Promise.all([
    db.staffMessage.findMany({
      where: { staffId: staff.id },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { id: true, fromOffice: true, body: true, createdAt: true, readAt: true },
    }),
    db.announcement.findMany({
      where: {
        deletedAt: null,
        publishedAt: { lte: now },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        ...(staff.teams.some((t) => t.isLead) ? {} : { audience: "ALL_STAFF" }),
      },
      orderBy: [{ pinned: "desc" }, { publishedAt: "desc" }],
      take: 20,
      select: { id: true, title: true, body: true, pinned: true, publishedAt: true },
    }),
  ]);
  await db.staffMessage.updateMany({
    where: { staffId: staff.id, fromOffice: true, readAt: null },
    data: { readAt: now },
  });
  return { messages, announcements };
}

export async function unreadFromOffice(userId: string) {
  return db.staffMessage.count({ where: { fromOffice: true, readAt: null, staff: { userId } } });
}

export async function sendToOffice(userId: string, raw: unknown): Promise<StaffResult> {
  const staff = await db.staff.findUnique({
    where: { userId },
    select: { id: true, firstName: true, preferredName: true, lastName: true },
  });
  if (!staff) return { ok: false, error: "No staff profile." };
  const body = bodySchema.safeParse(raw);
  if (!body.success) return { ok: false, error: body.error.issues[0]!.message };
  await db.staffMessage.create({
    data: { staffId: staff.id, fromOffice: false, authorUserId: userId, body: body.data },
  });
  await notifyStaff({
    permission: "staff.edit",
    title: `Message from ${staff.preferredName ?? staff.firstName} ${staff.lastName}`,
    body: body.data.slice(0, 200),
    entity: { type: "StaffMessage", id: staff.id },
  });
  return { ok: true };
}

// ── Office side ──
export async function officeThreads() {
  const rows = await db.staffMessage.groupBy({
    by: ["staffId"],
    _max: { createdAt: true },
    orderBy: { _max: { createdAt: "desc" } },
    take: 50,
  });
  const [staff, unread] = await Promise.all([
    db.staff.findMany({
      where: { id: { in: rows.map((r) => r.staffId) } },
      select: { id: true, firstName: true, preferredName: true, lastName: true },
    }),
    db.staffMessage.groupBy({
      by: ["staffId"],
      where: { fromOffice: false, readAt: null },
      _count: { _all: true },
    }),
  ]);
  return rows.map((r) => {
    const s = staff.find((x) => x.id === r.staffId);
    return {
      staffId: r.staffId,
      name: s ? `${s.preferredName ?? s.firstName} ${s.lastName}` : "Former staff",
      lastAt: r._max.createdAt,
      unread: unread.find((u) => u.staffId === r.staffId)?._count._all ?? 0,
    };
  });
}

export async function officeThread(staffId: string) {
  if (!isId(staffId)) return [];
  const messages = await db.staffMessage.findMany({
    where: { staffId },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { id: true, fromOffice: true, body: true, createdAt: true, readAt: true },
  });
  await db.staffMessage.updateMany({
    where: { staffId, fromOffice: false, readAt: null },
    data: { readAt: new Date() },
  });
  return messages;
}

export async function replyToStaff(
  user: Actor,
  staffId: string,
  raw: unknown,
): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !isId(staffId))
    return { ok: false, error: "You don't have permission to message staff." };
  const body = bodySchema.safeParse(raw);
  if (!body.success) return { ok: false, error: body.error.issues[0]!.message };
  const staff = await db.staff.findFirst({
    where: { id: staffId, deletedAt: null },
    select: { userId: true },
  });
  if (!staff) return { ok: false, error: "Staff member not found." };
  await db.staffMessage.create({
    data: { staffId, fromOffice: true, authorUserId: user.id, body: body.data },
  });
  await notifyUser(staff.userId, {
    title: "New message from the office",
    body: body.data.slice(0, 200),
    href: "/staff/messages",
  });
  return { ok: true };
}

// ── Announcements ──
export const announcementSchema = z.object({
  title: z.string().trim().min(3, "Add a title").max(120),
  body: z.string().trim().min(3, "Write the announcement").max(2000),
  audience: z.enum(["ALL_STAFF", "TEAM_LEADS"]).default("ALL_STAFF"),
  pinned: z.boolean().default(false),
  /** Last Toronto day it shows (yyyy-mm-dd); it disappears at midnight after. */
  expiresOn: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")]).nullish(),
});

export async function listAnnouncements() {
  return db.announcement.findMany({
    where: { deletedAt: null },
    orderBy: [{ pinned: "desc" }, { publishedAt: "desc" }],
    take: 50,
  });
}

export async function createAnnouncement(
  user: Actor,
  raw: z.input<typeof announcementSchema>,
): Promise<StaffResult<{ id: string; pushed: number }>> {
  if (!can(user, "staff.edit"))
    return { ok: false, error: "You don't have permission to post announcements." };
  const d = announcementSchema.safeParse(raw);
  if (!d.success)
    return {
      ok: false,
      error: d.error.issues[0]?.message ?? "Check the announcement.",
      fieldErrors: Object.fromEntries(d.error.issues.map((i) => [String(i.path[0]), i.message])),
    };
  const { expiresOn, ...rest } = d.data;
  const a = await db.announcement.create({
    data: {
      ...rest,
      expiresAt: expiresOn ? torontoMinuteToUtc(addDaysYmd(expiresOn, 1), 0) : null,
      createdById: user.id,
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "Announcement",
    entityId: a.id,
    after: { title: a.title, audience: a.audience },
  });
  const recipients = await db.staff.findMany({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      ...(a.audience === "TEAM_LEADS"
        ? {
            OR: [
              { teams: { some: { isLead: true } } },
              { user: { roles: { some: { role: { key: "TEAM_LEAD" } } } } },
            ],
          }
        : {}),
    },
    select: { userId: true },
  });
  let pushed = 0;
  for (const r of recipients)
    pushed += await sendPush(r.userId, {
      title: a.title,
      body: a.body.slice(0, 200),
      url: "/staff/messages",
      tag: `announcement-${a.id}`,
    });
  return { ok: true, id: a.id, pushed };
}

export async function deleteAnnouncement(user: Actor, id: string): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !isId(id))
    return { ok: false, error: "You don't have permission." };
  const { count } = await db.announcement.updateMany({
    where: { id, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  if (!count) return { ok: false, error: "Announcement not found." };
  await logAudit({
    actor: { id: user.id },
    action: "DELETE",
    entity: "Announcement",
    entityId: id,
  });
  return { ok: true };
}

/** Badge counts for the admin Staff & HR section tabs. */
export async function staffSectionCounts() {
  const [pendingTimeOff, applicants, unreadMessages] = await Promise.all([
    db.timeOffRequest.count({ where: { status: "PENDING" } }),
    db.staff.count({
      where: {
        deletedAt: null,
        hiringStage: {
          in: ["APPLIED", "PHONE_SCREEN", "INTERVIEW", "BACKGROUND_CHECK", "TRIAL_SHIFT"],
        },
      },
    }),
    db.staffMessage.count({ where: { fromOffice: false, readAt: null } }),
  ]);
  return { pendingTimeOff, applicants, unreadMessages };
}
