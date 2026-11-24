import Link from "next/link";

import { StaffSections } from "@/components/admin/staff/staff-sections";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { officeThreads, staffSectionCounts } from "@/server/services/staff-app/messages";

export const metadata = { title: "Staff messages" };
const when = (d: Date | null) =>
  d
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Toronto",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(d)
    : "";

/** Office inbox for cleaner chat threads (one per staff member). */
export default async function StaffMessagesInbox() {
  await requirePermission("staff.view", { resource: "/admin/staff/messages" });
  const [threads, counts, staff] = await Promise.all([
    officeThreads(),
    staffSectionCounts(),
    db.staff.findMany({
      where: { deletedAt: null, status: { in: ["ACTIVE", "ONBOARDING", "ON_LEAVE"] } },
      orderBy: { firstName: "asc" },
      select: { id: true, firstName: true, preferredName: true, lastName: true },
    }),
  ]);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Staff & HR"
        description="Chat with cleaners. They see replies in the staff app (and get a push if enabled)."
      />
      <StaffSections {...counts} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section
          aria-labelledby="threads-h"
          className="rounded-card-admin border border-line bg-surface shadow-card"
        >
          <h2
            id="threads-h"
            className="border-b border-line px-5 py-3 font-display text-lg font-bold text-ink"
          >
            Conversations
          </h2>
          <ul className="divide-y divide-line">
            {threads.map((t) => (
              <li key={t.staffId}>
                <Link
                  href={`/admin/staff/messages/${t.staffId}`}
                  className="flex min-h-14 items-center justify-between gap-3 px-5 py-3 hover:bg-ground focus-visible:outline-2 focus-visible:outline-green"
                >
                  <span className="font-semibold text-ink">{t.name}</span>
                  <span className="flex items-center gap-2 text-sm text-ink-muted">
                    {when(t.lastAt)}
                    {t.unread ? (
                      <span className="rounded-pill bg-coral-tint px-2 text-xs font-semibold text-coral">
                        {t.unread} new
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
            {!threads.length && <li className="px-5 py-6 text-ink-2">No messages yet.</li>}
          </ul>
        </section>
        <form
          method="get"
          action="/admin/staff/messages/new"
          className="flex flex-col gap-2 rounded-card-admin border border-line bg-surface p-4 shadow-card"
          aria-labelledby="new-h"
        >
          <h2 id="new-h" className="font-display text-lg font-bold text-ink">
            Message someone
          </h2>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Staff member
            <select
              name="staff"
              required
              className="min-h-11 rounded-input border border-line-strong bg-surface px-3 text-[15px]"
            >
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.preferredName ?? s.firstName} {s.lastName}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="inline-flex min-h-11 items-center justify-center rounded-pill bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover"
          >
            Open conversation
          </button>
        </form>
      </div>
    </div>
  );
}
