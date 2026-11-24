import { AnnouncementForm, DeleteAnnouncement } from "@/components/admin/staff/announcement-form";
import { StaffSections } from "@/components/admin/staff/staff-sections";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { listAnnouncements, staffSectionCounts } from "@/server/services/staff-app/messages";

export const metadata = { title: "Announcements" };
const when = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);

/** Office announcements shown on the staff app's Today and Messages screens (pushed on post). */
export default async function Announcements() {
  const user = await requirePermission("staff.view", { resource: "/admin/staff/announcements" });
  const [items, counts] = await Promise.all([listAnnouncements(), staffSectionCounts()]);
  const canEdit = can(user, "staff.edit");
  const now = new Date();
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Staff & HR"
        description="Announcements appear in the staff app and are sent as a push notification."
      />
      <StaffSections {...counts} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {canEdit && <AnnouncementForm />}
        <section aria-labelledby="list-h" className="flex flex-col gap-3">
          <h2 id="list-h" className="font-display text-lg font-bold text-ink">
            Posted
          </h2>
          {items.map((a) => {
            const expired = a.expiresAt && a.expiresAt <= now;
            return (
              <article
                key={a.id}
                className="rounded-card-admin border border-line bg-surface p-4 shadow-card"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-ink">{a.title}</h3>
                    <p className="text-sm text-ink-muted">
                      {when(a.publishedAt)} ·{" "}
                      {a.audience === "TEAM_LEADS" ? "Team leads" : "All staff"}
                      {a.pinned ? " · Pinned" : ""}
                      {a.expiresAt
                        ? ` · ${expired ? "expired" : "until"} ${when(a.expiresAt)}`
                        : ""}
                    </p>
                  </div>
                  {canEdit && <DeleteAnnouncement id={a.id} />}
                </div>
                <p className="mt-2 text-[15px] whitespace-pre-line text-ink-2">{a.body}</p>
              </article>
            );
          })}
          {!items.length && <p className="text-ink-2">No announcements yet.</p>}
        </section>
      </div>
    </div>
  );
}
