import { UserX } from "lucide-react";

import { TodayView } from "@/components/staff/app/today-view";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { logoutAction } from "@/server/auth/actions";
import { requireUser } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { getStaffToday } from "@/server/services/staff-app/today";

export const metadata = { title: "Today" };

/** Today: greeting, clock stats, current + next visit, the rest of the day, office announcements. */
export default async function StaffHome() {
  const user = await requireUser();
  const today = await getStaffToday(user.id);
  if (!today)
    return (
      <div className="flex flex-col gap-4">
        <EmptyState
          icon={UserX}
          title="No staff profile"
          description="Ask the office to link your login to your staff record."
        />
        <form action={logoutAction}>
          <Button type="submit" variant="secondary" size="md" className="w-full">
            Sign out
          </Button>
        </form>
      </div>
    );
  const unacknowledged = await db.assignment.count({
    where: {
      staffId: today.me.staffId,
      publishedAt: { not: null },
      acknowledgedAt: null,
      job: {
        windowStart: { gte: new Date(), lt: new Date(Date.now() + 14 * 86_400_000) },
        status: { notIn: ["CANCELLED"] },
      },
    },
  });
  return <TodayView initial={today} unacknowledged={unacknowledged} />;
}
