import Link from "next/link";
import { CheckCircle2, CircleAlert, PlugZap } from "lucide-react";

import { cn } from "@/lib/utils";
import { SyncNowButton } from "@/components/admin/invoices/invoice-buttons";
import { QboMappingForm } from "@/components/admin/settings/qbo-mapping-form";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { qboConfigured } from "@/server/integrations/quickbooks";
import {
  getConnection,
  mappingOptions,
  parseMapping,
} from "@/server/services/accounting/qbo-connection";

export const metadata = { title: "Accounting" };

const at = (d: Date | null) =>
  d
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Toronto",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(d)
    : "—";
const card = "flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-5";
const ENTITY_HREF: Record<string, (id: string) => string> = {
  Invoice: (id) => `/admin/invoices?invoice=${id}`,
  Client: (id) => `/admin/clients/${id}`,
};

/** QuickBooks Online: connect (OAuth), map services/HST/deposit account, and the per-record sync log. */
/** OAuth start is a route handler: a full navigation, not a client-side page link. */
const CONNECT_URL = "/api/integrations/quickbooks/connect";

export default async function AccountingSettings({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string }>;
}) {
  const user = await requirePermission("settings.view", { resource: "/admin/settings/accounting" });
  const sp = await searchParams;
  const manage = can(user, "settings.manage");
  const conn = await getConnection();
  const live = conn && conn.status !== "DISCONNECTED";
  const [counts, problems, options, services] = await Promise.all([
    db.syncRecord.groupBy({ by: ["status"], where: { provider: "QUICKBOOKS" }, _count: true }),
    db.syncRecord.findMany({
      where: { provider: "QUICKBOOKS", status: { in: ["FAILED", "PENDING"] } },
      orderBy: { updatedAt: "desc" },
      take: 50,
    }),
    live && conn.status === "CONNECTED" ? mappingOptions() : null,
    db.service.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  const count = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Accounting"
        description="Push customers, invoices, payments, refunds and credit notes to QuickBooks Online."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Accounting" },
        ]}
      />
      {sp.connected && (
        <p
          role="status"
          className="rounded-xl bg-green-tint px-4 py-3 font-semibold text-green-dark"
        >
          QuickBooks connected. Map your items below, then new invoices sync automatically.
        </p>
      )}
      {sp.error && (
        <p role="alert" className="rounded-xl bg-coral-tint px-4 py-3 font-semibold text-coral">
          {sp.error}
        </p>
      )}

      <section aria-labelledby="conn-h" className={card}>
        <h2 id="conn-h" className="font-display text-lg font-bold text-ink">
          QuickBooks Online
        </h2>
        {live ? (
          <div className="flex flex-wrap items-center gap-3">
            {conn.status === "CONNECTED" ? (
              <CheckCircle2 aria-hidden className="size-6 text-green" />
            ) : (
              <CircleAlert aria-hidden className="size-6 text-coral" />
            )}
            <p className="text-[15px]">
              <span className="font-semibold">
                {conn.status === "CONNECTED" ? "Connected" : "Needs reconnecting"}
              </span>{" "}
              to {conn.companyName ?? `company ${conn.realmId}`} ({conn.environment}) · since{" "}
              {at(conn.createdAt)}
              {conn.lastError && <span className="block text-sm text-coral">{conn.lastError}</span>}
            </p>
            {manage && conn.status !== "CONNECTED" && (
              <a
                href={CONNECT_URL}
                className="inline-flex min-h-11 items-center gap-2 rounded-pill bg-green px-5 font-semibold text-white hover:bg-green-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
              >
                <PlugZap aria-hidden className="size-4" /> Reconnect
              </a>
            )}
          </div>
        ) : qboConfigured() ? (
          manage ? (
            <a
              href={CONNECT_URL}
              className="inline-flex min-h-11 w-fit items-center gap-2 rounded-pill bg-green px-5 font-semibold text-white hover:bg-green-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
            >
              <PlugZap aria-hidden className="size-4" /> Connect QuickBooks
            </a>
          ) : (
            <p className="text-ink-2">Not connected. Ask an owner to connect QuickBooks.</p>
          )
        ) : (
          <p className="text-ink-2">
            Not set up. Add <code>QBO_CLIENT_ID</code> and <code>QBO_CLIENT_SECRET</code> from your
            Intuit developer app to the environment, with the redirect URI{" "}
            <code>{"{APP_URL}"}/api/integrations/quickbooks/callback</code>.
          </p>
        )}
      </section>

      {live && options && (
        <section aria-labelledby="map-h" className={card}>
          <h2 id="map-h" className="font-display text-lg font-bold text-ink">
            Mapping
          </h2>
          {"error" in options ? (
            <p role="alert" className="text-coral">
              Couldn&apos;t load QuickBooks lists: {options.error}
            </p>
          ) : (
            <QboMappingForm
              services={services}
              options={options}
              mapping={parseMapping(conn.mapping)}
              canManage={manage}
            />
          )}
        </section>
      )}

      <section aria-labelledby="log-h" className={card}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="log-h" className="font-display text-lg font-bold text-ink">
            Sync status
          </h2>
          <p className="text-sm text-ink-2">
            {count("SYNCED")} synced · {count("PENDING")} pending ·{" "}
            <span className={cn(count("FAILED") > 0 && "font-semibold text-coral")}>
              {count("FAILED")} errors
            </span>{" "}
            · {count("SKIPPED")} skipped
          </p>
        </div>
        {problems.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[15px]">
              <caption className="sr-only">Records waiting to sync or with errors</caption>
              <thead>
                <tr className="border-b border-line text-left text-sm text-ink-2">
                  <th className="py-2 font-semibold">Record</th>
                  <th className="py-2 font-semibold">Status</th>
                  <th className="py-2 font-semibold">Error</th>
                  <th className="py-2 font-semibold">Next try</th>
                  <th className="py-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {problems.map((r) => (
                  <tr
                    key={r.id}
                    className="border-b border-line align-top"
                    data-sync-entity={r.entity}
                  >
                    <td className="py-2 pr-3">
                      {ENTITY_HREF[r.entity] ? (
                        <Link
                          href={ENTITY_HREF[r.entity]!(r.entityId)}
                          className="font-semibold text-ink underline"
                        >
                          {r.entity}
                        </Link>
                      ) : (
                        <span className="font-semibold">{r.entity}</span>
                      )}{" "}
                      <span className="text-xs text-ink-muted">{r.entityId.slice(0, 8)}</span>
                    </td>
                    <td
                      className={cn(
                        "py-2 pr-3 font-semibold",
                        r.status === "FAILED" ? "text-coral" : "text-ink-2",
                      )}
                    >
                      {r.status === "FAILED" ? `Error (${r.attempts} tries)` : "Pending"}
                    </td>
                    <td className="max-w-[360px] py-2 pr-3 text-sm text-ink-2">
                      {r.lastError ?? "—"}
                    </td>
                    <td className="py-2 pr-3 text-sm whitespace-nowrap">
                      {r.nextAttemptAt
                        ? at(r.nextAttemptAt)
                        : r.status === "FAILED"
                          ? "Manual retry"
                          : "—"}
                    </td>
                    <td className="py-2">
                      {can(user, "invoices.edit") && (
                        <SyncNowButton entity={r.entity} entityId={r.entityId} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-ink-2">
            {live ? "Everything is in sync." : "Nothing has been synced yet."}
          </p>
        )}
      </section>
    </div>
  );
}
