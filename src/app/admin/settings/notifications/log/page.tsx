import { DeliveryLog, STATUS_STYLE } from "@/components/admin/notifications/delivery-log";
import { NotificationTabs } from "@/components/admin/notifications/tabs";
import { nativeSelectClass as sel } from "@/components/admin/leads/native-select";
import { PageHeader } from "@/components/ui/page-header";
import { EVENTS } from "@/lib/notify-events";
import { requirePermission } from "@/server/auth/current-user";
import { deliveryLog } from "@/server/services/notify/admin";

export const metadata = { title: "Delivery log" };

/** Every automated message with its delivery status (Postmark / Twilio webhooks update it). */
export default async function DeliveryLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requirePermission("settings.view", { resource: "/admin/settings/notifications/log" });
  const f = await searchParams;
  const { rows, last7 } = await deliveryLog(
    { status: f.status, channel: f.channel, event: f.event, q: f.q?.slice(0, 80) },
    200,
  );
  const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Notifications"
        description="Delivery log: queued, sent, delivered, bounced, failed or not sent (and why)."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Notifications" },
        ]}
      />
      <NotificationTabs />
      <p className="text-sm text-ink-2">
        Last 7 days:{" "}
        {Object.entries(STATUS_STYLE)
          .filter(([k]) => last7[k])
          .map(([k, v]) => `${last7[k]} ${v.label.toLowerCase()}`)
          .join(" · ") || "nothing yet"}
      </p>
      <form
        method="get"
        aria-label="Filter the log"
        className="flex flex-wrap items-end gap-3 rounded-card-admin border border-line bg-surface p-3"
      >
        <label className={field}>
          Status
          <select name="status" defaultValue={f.status ?? ""} className={sel}>
            <option value="">Any</option>
            {Object.entries(STATUS_STYLE)
              .filter(([k]) => k !== "READ")
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
          </select>
        </label>
        <label className={field}>
          Channel
          <select name="channel" defaultValue={f.channel ?? ""} className={sel}>
            <option value="">Any</option>
            <option value="EMAIL">Email</option>
            <option value="SMS">SMS</option>
            <option value="PUSH">Push</option>
          </select>
        </label>
        <label className={field}>
          Event
          <select name="event" defaultValue={f.event ?? ""} className={sel}>
            <option value="">Any</option>
            {EVENTS.map((e) => (
              <option key={e.key} value={e.key}>
                {e.label}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          Recipient or subject
          <input name="q" defaultValue={f.q ?? ""} className={`${sel} w-56`} />
        </label>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
        >
          Apply
        </button>
      </form>
      <section
        aria-label="Messages"
        className="rounded-card-admin border border-line bg-surface px-4 py-2"
      >
        <DeliveryLog rows={rows} />
      </section>
    </div>
  );
}
