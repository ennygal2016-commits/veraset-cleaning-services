import { NotificationTabs } from "@/components/admin/notifications/tabs";
import {
  RetryDeliveryButton,
  WebhookActions,
  WebhookForm,
} from "@/components/admin/notifications/webhook-forms";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { WEBHOOK_EVENTS } from "@/server/services/notify/webhooks-out";

export const metadata = { title: "Webhooks" };
const at = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(d);
const card = "flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4";

/** Outgoing webhooks: endpoints (signed with HMAC-SHA256), and the delivery / retry log. */
export default async function WebhooksPage() {
  const user = await requirePermission("settings.view", { resource: "/admin/settings/webhooks" });
  const manage = can(user, "settings.manage");
  const [endpoints, deliveries] = await Promise.all([
    db.webhookEndpoint.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        url: true,
        description: true,
        events: true,
        active: true,
        _count: { select: { deliveries: true } },
      },
    }),
    db.webhookDelivery.findMany({
      where: { endpoint: { deletedAt: null } },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { endpoint: { select: { url: true } } },
    }),
  ]);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Notifications"
        description="Webhooks send events (booking.created, job.completed, invoice.paid…) to other tools such as Zapier."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Webhooks" },
        ]}
      />
      <NotificationTabs />
      <div className="grid gap-5 xl:grid-cols-2">
        <section aria-labelledby="ep-h" className={card}>
          <h2 id="ep-h" className="font-display text-lg font-bold text-ink">
            Endpoints
          </h2>
          <ul className="flex flex-col divide-y divide-line">
            {endpoints.map((e) => (
              <li key={e.id} className="flex flex-col gap-2 py-3 text-[15px]">
                <span className="font-mono text-sm break-all text-ink">{e.url}</span>
                <span className="text-sm text-ink-2">
                  {e.description ? `${e.description} · ` : ""}
                  {e.events.length ? e.events.join(", ") : "All events"} · {e._count.deliveries}{" "}
                  deliveries{e.active ? "" : " · paused"}
                </span>
                {manage && <WebhookActions id={e.id} />}
              </li>
            ))}
            {!endpoints.length && <li className="py-3 text-ink-2">No webhooks yet.</li>}
          </ul>
          <details className="text-sm text-ink-2">
            <summary className="min-h-11 cursor-pointer content-center font-semibold">
              How to verify the signature
            </summary>
            <p>
              Each POST has <code>Brightnest-Signature: t=&lt;unix seconds&gt;,v1=&lt;hex&gt;</code>
              . Compute HMAC-SHA256 of <code>&quot;&lt;t&gt;.&lt;raw body&gt;&quot;</code> with your
              secret and compare it to v1; reject timestamps older than 5 minutes.{" "}
              <code>Brightnest-Event</code> names the event and <code>Brightnest-Delivery</code> is
              a unique id (use it to ignore repeats). Failed deliveries retry after 1, 5, 30, 120
              and 720 minutes.
            </p>
          </details>
        </section>
        {manage && (
          <section aria-labelledby="new-h" className={card}>
            <h2 id="new-h" className="font-display text-lg font-bold text-ink">
              Add a webhook
            </h2>
            <WebhookForm events={WEBHOOK_EVENTS} />
          </section>
        )}
      </div>
      <section aria-labelledby="dl-h" className={card}>
        <h2 id="dl-h" className="font-display text-lg font-bold text-ink">
          Recent deliveries
        </h2>
        <ol className="flex flex-col divide-y divide-line">
          {deliveries.map((d) => (
            <li
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-[15px]"
              data-webhook-status={d.status}
            >
              <span className="min-w-0">
                <span className="font-mono text-sm font-semibold">{d.event}</span>{" "}
                <span className="text-sm text-ink-2">→ {d.endpoint.url}</span>
                <span className="block text-xs text-ink-muted">
                  {at(d.createdAt)} · {d.attempts} attempt{d.attempts === 1 ? "" : "s"}
                  {d.lastStatusCode ? ` · HTTP ${d.lastStatusCode}` : ""}
                  {d.lastError ? ` · ${d.lastError}` : ""}
                  {d.status === "PENDING" && d.nextAttemptAt
                    ? ` · next try ${at(d.nextAttemptAt)}`
                    : ""}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    "rounded-pill px-2.5 py-0.5 text-xs font-semibold",
                    d.status === "SUCCEEDED"
                      ? "bg-green-tint text-green-dark"
                      : d.status === "FAILED"
                        ? "bg-coral-tint text-coral"
                        : "bg-sun-tint text-sun-ink",
                  )}
                >
                  {d.status === "SUCCEEDED"
                    ? "Delivered"
                    : d.status === "FAILED"
                      ? "Failed"
                      : "Retrying"}
                </span>
                {manage && d.status !== "SUCCEEDED" && <RetryDeliveryButton id={d.id} />}
              </span>
            </li>
          ))}
          {!deliveries.length && <li className="py-3 text-ink-2">No deliveries yet.</li>}
        </ol>
      </section>
    </div>
  );
}
