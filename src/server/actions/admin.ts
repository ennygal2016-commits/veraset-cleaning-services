"use server";

/** Admin shell actions: global search, notifications, dashboard live statuses. */
import { requirePermission } from "@/server/auth/current-user";
import { adminSearch, type SearchGroup } from "@/server/services/admin-search";
import { liveJobStatuses } from "@/server/services/dashboard";
import { listNotifications, markRead, unreadCount } from "@/server/services/notifications";
import { textArg, uuidList } from "@/lib/validation/args";

export async function searchAction(query: string): Promise<SearchGroup[]> {
  const user = await requirePermission("admin.access", { api: true });
  return adminSearch(user, textArg(query, 100));
}

export async function notificationsAction() {
  const user = await requirePermission("admin.access", { api: true });
  const [items, unread] = await Promise.all([listNotifications(user.id), unreadCount(user.id)]);
  return {
    items: items.map((n) => ({
      ...n,
      createdAt: n.createdAt.toISOString(),
      readAt: n.readAt?.toISOString() ?? null,
    })),
    unread,
  };
}

export async function markNotificationsReadAction(ids: string[] | "all") {
  const user = await requirePermission("admin.access", { api: true });
  await markRead(user.id, ids === "all" ? "all" : uuidList(ids));
  return { unread: await unreadCount(user.id) };
}

export async function liveJobsAction() {
  await requirePermission("dashboard.view", { api: true });
  return liveJobStatuses();
}
