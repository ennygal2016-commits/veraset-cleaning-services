import Link from "next/link";

import { ChannelToggle } from "@/components/admin/notifications/template-editor";
import { NotificationTabs } from "@/components/admin/notifications/tabs";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { listEventSettings } from "@/server/services/notify/admin";

export const metadata = { title: "Notifications" };
const AUDIENCE = { client: "To clients", staff: "To cleaners", office: "To the office" } as const;

/** Every automated message: channels on/off, edited badge, link to the editor. */
export default async function NotificationsSettings() {
  const user = await requirePermission("settings.view", {
    resource: "/admin/settings/notifications",
  });
  const events = await listEventSettings();
  const manage = can(user, "settings.manage");
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Notifications"
        description="Every automated message, by who receives it. Switch channels on or off and edit the wording. SMS isn't sent 9 pm–8 am except same-day visit updates."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Notifications" },
        ]}
      />
      <NotificationTabs />
      {(Object.keys(AUDIENCE) as (keyof typeof AUDIENCE)[]).map((a) => (
        <section
          key={a}
          aria-labelledby={`aud-${a}`}
          className="flex flex-col gap-2 rounded-card-admin border border-line bg-surface p-4"
        >
          <h2 id={`aud-${a}`} className="font-display text-lg font-bold text-ink">
            {AUDIENCE[a]}
          </h2>
          <ul className="flex flex-col divide-y divide-line">
            {events
              .filter((e) => e.audience === a)
              .map((e) => (
                <li
                  key={e.key}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                  data-event={e.key}
                >
                  <span className="min-w-0 flex-1">
                    <Link
                      href={`/admin/settings/notifications/${e.key}`}
                      className="font-semibold text-ink underline"
                    >
                      {e.label}
                    </Link>
                    {e.channels.some((c) => c.edited) && (
                      <span className="ml-2 rounded-pill bg-sun-tint px-2 py-0.5 text-xs font-semibold text-sun-ink">
                        Edited
                      </span>
                    )}
                    <span className="block text-sm text-ink-2">{e.description}</span>
                  </span>
                  <span className="flex flex-wrap gap-3">
                    {e.channels.map((c) => (
                      <ChannelToggle
                        key={c.channel}
                        event={e.key}
                        channel={c.channel}
                        enabled={c.enabled}
                        canManage={manage}
                        label={e.label}
                      />
                    ))}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
