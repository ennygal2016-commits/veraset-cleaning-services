import Link from "next/link";
import { ChevronRight, Download, PackagePlus, Users } from "lucide-react";

import { PushToggle } from "@/components/staff/app/push-toggle";
import { Button } from "@/components/ui/button";
import { env } from "@/env";
import { can } from "@/server/auth/can";
import { logoutAction } from "@/server/auth/actions";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

export const metadata = { title: "Profile" };

/** Profile: my details, notifications, install hint, team-lead tools, sign out. */
export default async function StaffProfile() {
  const user = await requirePermission("staffapp.access", { resource: "/staff/profile" });
  const staff = await db.staff.findUnique({
    where: { userId: user.id },
    select: {
      firstName: true,
      lastName: true,
      preferredName: true,
      employeeNumber: true,
      phone: true,
      teams: { select: { isLead: true, team: { select: { name: true } } } },
    },
  });
  const lead = can(user, "quality.edit");
  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="me-h" className="rounded-card border border-line bg-surface p-4">
        <h2 id="me-h" className="font-display text-xl font-bold text-ink">
          {staff ? `${staff.preferredName ?? staff.firstName} ${staff.lastName}` : user.name}
        </h2>
        <dl className="mt-2 grid gap-1 text-[15px] text-ink-2">
          {staff?.employeeNumber && (
            <div>
              <dt className="inline font-semibold">Employee #</dt>{" "}
              <dd className="inline">{staff.employeeNumber}</dd>
            </div>
          )}
          <div>
            <dt className="inline font-semibold">Email</dt> <dd className="inline">{user.email}</dd>
          </div>
          {staff?.phone && (
            <div>
              <dt className="inline font-semibold">Phone</dt>{" "}
              <dd className="inline">{staff.phone}</dd>
            </div>
          )}
          {staff?.teams.length ? (
            <div>
              <dt className="inline font-semibold">Team</dt>{" "}
              <dd className="inline">
                {staff.teams.map((t) => `${t.team.name}${t.isLead ? " (lead)" : ""}`).join(", ")}
              </dd>
            </div>
          ) : null}
        </dl>
        <p className="mt-2 text-xs text-ink-muted">
          Something wrong? Message the office to update your details.
        </p>
      </section>

      <Link
        href="/staff/supplies"
        className="flex min-h-14 items-center justify-between rounded-card border border-line bg-surface px-4 font-semibold text-ink focus-visible:outline-2 focus-visible:outline-green"
      >
        <span className="flex items-center gap-2">
          <PackagePlus aria-hidden className="size-5 text-green" /> Request supplies
        </span>
        <ChevronRight aria-hidden className="size-5" />
      </Link>

      {lead && (
        <Link
          href="/staff/team"
          className="flex min-h-14 items-center justify-between rounded-card border border-line bg-surface px-4 font-semibold text-ink focus-visible:outline-2 focus-visible:outline-green"
        >
          <span className="flex items-center gap-2">
            <Users aria-hidden className="size-5 text-green" /> My team today
          </span>
          <ChevronRight aria-hidden className="size-5" />
        </Link>
      )}

      <section aria-labelledby="notif-h" className="rounded-card border border-line bg-surface p-4">
        <h2 id="notif-h" className="mb-2 font-display text-lg font-bold text-ink">
          Notifications
        </h2>
        <PushToggle vapidKey={env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null} />
      </section>

      <section
        aria-labelledby="install-h"
        className="rounded-card border border-line bg-surface p-4"
      >
        <h2
          id="install-h"
          className="flex items-center gap-2 font-display text-lg font-bold text-ink"
        >
          <Download aria-hidden className="size-5 text-green" /> Install the app
        </h2>
        <ul className="mt-2 list-disc pl-5 text-[15px] text-ink-2">
          <li>
            <strong>iPhone:</strong> open this page in Safari, tap Share, then “Add to Home Screen”.
          </li>
          <li>
            <strong>Android:</strong> in Chrome, tap the menu, then “Install app”.
          </li>
        </ul>
        <p className="mt-2 text-sm text-ink-muted">
          Once installed, today’s visits and checklists keep working without signal.
        </p>
      </section>

      <form action={logoutAction}>
        <Button type="submit" variant="secondary" size="md" className="w-full">
          Sign out
        </Button>
      </form>
    </div>
  );
}
