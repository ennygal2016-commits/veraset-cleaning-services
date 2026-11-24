/** Counts for the admin shell: sidebar badges (cached 30 s, shared) and unread notifications (per user). */
import "server-only";

import { unstable_cache } from "next/cache";

import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";

import { DASHBOARD_TAG } from "./dashboard";
import { unreadCount } from "./notifications";

const badgeCounts = unstable_cache(
  async () => {
    const [newLeads, openTickets] = await Promise.all([
      db.lead.count({ where: { deletedAt: null, status: "NEW" } }),
      db.ticket.count({
        where: { deletedAt: null, status: { in: ["OPEN", "PENDING", "IN_PROGRESS"] } },
      }),
    ]);
    return { newLeads, openTickets };
  },
  ["admin-badges"],
  { revalidate: 30, tags: [DASHBOARD_TAG] },
);

export async function shellCounts(user: Pick<AuthUser, "id" | "permissions">) {
  const [badges, unread] = await Promise.all([badgeCounts(), unreadCount(user.id)]);
  return {
    badges: {
      newLeads: can(user, "leads.view") ? badges.newLeads : 0,
      openTickets: can(user, "support.view") ? badges.openTickets : 0,
    },
    unread,
  };
}
