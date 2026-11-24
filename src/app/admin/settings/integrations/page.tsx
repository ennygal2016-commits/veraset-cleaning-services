import Link from "next/link";
import { CircleCheck, CircleMinus } from "lucide-react";

import { IntegrationTest } from "@/components/admin/settings/integration-test";
import { SettingForm } from "@/components/admin/settings/setting-form";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { integrationStatuses } from "@/server/services/settings/integrations";
import { readSetting } from "@/server/services/settings/store";

export const metadata = { title: "Integrations" };
const card = "flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-5";

/** Connection status, test buttons and webhook URLs. Keys are set in the server environment only. */
export default async function IntegrationsPage() {
  const user = await requirePermission("settings.view", {
    resource: "/admin/settings/integrations",
  });
  const canEdit = can(user, "settings.manage");
  const [items, office, review] = await Promise.all([
    integrationStatuses(),
    readSetting("notifications.officeEmail"),
    readSetting("reviews.google"),
  ]);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Integrations"
        description="API keys and secrets live in the server environment (never in the database or this page). Set them in your hosting provider, then use Test."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Integrations" },
        ]}
      />
      {items.map((i) => (
        <section
          key={i.key}
          aria-labelledby={`int-${i.key}`}
          className={card}
          data-integration={i.key}
        >
          <div className="flex flex-wrap items-center gap-3">
            <h2 id={`int-${i.key}`} className="font-display text-lg font-bold text-ink">
              {i.name}
            </h2>
            <StatusChip
              kind="setting"
              status={
                i.state === "connected" ? "CONNECTED" : i.state === "partial" ? "PARTIAL" : "OFF"
              }
            />
            <span className="text-ink-2">{i.purpose}</span>
          </div>
          <ul className="flex flex-col gap-1">
            {i.checks.map((c) => (
              <li key={c.label} className="flex items-start gap-2 text-[15px]">
                {c.ok ? (
                  <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-green" />
                ) : (
                  <CircleMinus aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-muted" />
                )}
                <span>
                  <span className="sr-only">{c.ok ? "Set: " : "Not set: "}</span>
                  <span className="font-semibold text-ink">{c.label}</span>
                  {c.detail ? <span className="text-ink-2"> — {c.detail}</span> : null}
                </span>
              </li>
            ))}
          </ul>
          {i.webhooks.length > 0 && (
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold text-ink-2">
                Webhook URLs to paste into {i.name}
              </h3>
              <dl className="flex flex-col gap-1">
                {i.webhooks.map((w) => (
                  <div key={w.label} className="flex flex-col sm:flex-row sm:gap-2">
                    <dt className="text-sm text-ink-2 sm:w-64">{w.label}</dt>
                    <dd>
                      <code className="rounded bg-admin-ground px-2 py-1 text-sm break-all text-ink">
                        {w.url}
                      </code>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          <details>
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-ink">
              Environment variables
            </summary>
            <p className="text-sm text-ink-2">
              <code>{i.envVars.join(", ")}</code>
            </p>
          </details>
          <div className="flex flex-wrap items-center gap-3">
            {canEdit && i.testable && <IntegrationTest integration={i.key} name={i.name} />}
            {i.manageHref && (
              <Link href={i.manageHref} className="text-sm font-semibold text-green underline">
                Manage connection
              </Link>
            )}
          </div>
        </section>
      ))}
      <section aria-labelledby="opts-h" className={card}>
        <div>
          <h2 id="opts-h" className="font-display text-lg font-bold text-ink">
            Options
          </h2>
          <p className="text-ink-2">Non-secret preferences stored with your settings.</p>
        </div>
        <SettingForm
          settingKey="notifications.officeEmail"
          canEdit={canEdit}
          value={office as Record<string, unknown>}
          fields={[
            {
              name: "email",
              label: "Office notification email",
              kind: "email",
              hint: "New leads, tickets, payment problems and other office alerts",
            },
          ]}
        />
        <SettingForm
          settingKey="reviews.google"
          canEdit={canEdit}
          value={review as Record<string, unknown>}
          fields={[
            {
              name: "reviewUrl",
              label: "Google review link",
              kind: "text",
              required: true,
              maxLength: 300,
              hint: "Shown to clients after a 5-star rating",
            },
          ]}
        />
      </section>
    </div>
  );
}
