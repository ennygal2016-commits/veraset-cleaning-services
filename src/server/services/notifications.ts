/**
 * In-app notifications for back-office users (the admin bell). Created alongside office emails
 * for events that need someone to act; each links to the record it's about.
 */
import "server-only";

import type { Permission } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { sendPush } from "@/server/integrations/push";

export type NotificationEntity = {
  type:
    | "Lead"
    | "Ticket"
    | "Job"
    | "Invoice"
    | "Quote"
    | "Client"
    | "Staff"
    | "StaffMessage"
    | "PrivacyRequest";
  id: string;
};

/** Where a notification about this entity should take you. */
export function hrefFor(entityType: string | null, entityId: string | null): string | null {
  if (!entityType || !entityId) return null;
  const map: Record<string, string> = {
    Lead: `/admin/leads/${entityId}`,
    Ticket: `/admin/support/${entityId}`,
    Job: `/admin/jobs/${entityId}`,
    Invoice: `/admin/invoices/${entityId}`,
    Quote: `/admin/leads/quotes/${entityId}`,
    Client: `/admin/clients/${entityId}`,
    Staff: `/admin/staff/${entityId}`,
    StaffMessage: `/admin/staff/messages/${entityId}`,
    PrivacyRequest: `/admin/settings/privacy/${entityId}`,
  };
  return map[entityType] ?? null;
}

/** Back-office users (active, admin access) holding `permission`. */
async function recipients(permission: Permission) {
  const users = await db.user.findMany({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      roles: { some: { role: { permissions: { some: { permission: { key: permission } } } } } },
      AND: {
        roles: {
          some: { role: { permissions: { some: { permission: { key: "admin.access" } } } } },
        },
      },
    },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

export async function notifyStaff(args: {
  permission: Permission;
  title: string;
  body: string;
  entity?: NotificationEntity;
}) {
  try {
    const ids = await recipients(args.permission);
    if (!ids.length) return;
    const now = new Date();
    await db.notification.createMany({
      data: ids.map((userId) => ({
        channel: "IN_APP" as const,
        status: "SENT" as const,
        userId,
        subject: args.title.slice(0, 200),
        body: args.body.slice(0, 1000),
        entityType: args.entity?.type ?? null,
        entityId: args.entity?.id ?? null,
        sentAt: now,
      })),
    });
  } catch (err) {
    console.error("[notifications] in-app notify failed:", (err as Error).message);
  }
}

/**
 * One in-app notification for a specific user (owner assignment, task reminders, quote accepted,
 * schedule changes), also sent as Web Push to their subscribed devices. `href` = where the push
 * opens (staff-app links for cleaners); defaults to the entity's admin page.
 */
export async function notifyUser(
  userId: string,
  args: { title: string; body: string; entity?: NotificationEntity; href?: string },
) {
  await sendPush(userId, {
    title: args.title,
    body: args.body,
    url: args.href ?? hrefFor(args.entity?.type ?? null, args.entity?.id ?? null) ?? "/",
  });
  try {
    await db.notification.create({
      data: {
        channel: "IN_APP",
        status: "SENT",
        userId,
        subject: args.title.slice(0, 200),
        body: args.body.slice(0, 1000),
        entityType: args.entity?.type ?? null,
        entityId: args.entity?.id ?? null,
        sentAt: new Date(),
      },
    });
  } catch (err) {
    console.error("[notifications] in-app notify failed:", (err as Error).message);
  }
}

export async function listNotifications(userId: string, take = 30) {
  const rows = await db.notification.findMany({
    where: { userId, channel: "IN_APP" },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      subject: true,
      body: true,
      entityType: true,
      entityId: true,
      readAt: true,
      createdAt: true,
    },
  });
  return rows.map((r) => ({ ...r, href: hrefFor(r.entityType, r.entityId) }));
}

export function unreadCount(userId: string) {
  return db.notification.count({ where: { userId, channel: "IN_APP", readAt: null } });
}

/** Only the owner's notifications are ever touched. */
export async function markRead(userId: string, ids: string[] | "all") {
  const where =
    ids === "all"
      ? { userId, channel: "IN_APP" as const, readAt: null }
      : { userId, channel: "IN_APP" as const, id: { in: ids.slice(0, 100) } };
  await db.notification.updateMany({ where, data: { readAt: new Date() } });
}
