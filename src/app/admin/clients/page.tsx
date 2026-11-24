import Link from "next/link";
import { Download, Plus, Upload } from "lucide-react";

import { CLIENT_STATUS, CLIENT_TYPE_LABEL, PLAN_LABEL } from "@/lib/client-labels";
import { ClientsTable } from "@/components/admin/clients/clients-table";
import { SavedViews } from "@/components/admin/clients/saved-views";
import { nativeSelectClass as sel } from "@/components/admin/leads/native-select";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import {
  filterOptions,
  filterQuery,
  LIST_LIMIT,
  listClients,
  parseClientFilters,
} from "@/server/services/clients/list";
import { listViews } from "@/server/services/saved-views";

export const metadata = { title: "Clients" };

const linkBtn =
  "inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green";

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePermission("clients.view", { resource: "/admin/clients" });
  const f = parseClientFilters(await searchParams);
  const query = filterQuery(f);
  const [{ rows, total }, opts, views] = await Promise.all([
    listClients(f),
    filterOptions(),
    listViews(user.id, "clients"),
  ]);
  const canEdit = can(user, "clients.edit");
  const canIo = can(user, "clients.export");
  const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Clients"
        description={`${total.toLocaleString("en-CA")} client${total === 1 ? "" : "s"}${query ? " match these filters" : ""}${total > LIST_LIMIT ? ` (showing the first ${LIST_LIMIT.toLocaleString("en-CA")}; export for all)` : ""}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {canIo && (
              <a href={`/admin/clients/export${query ? `?${query}` : ""}`} className={linkBtn}>
                <Download aria-hidden className="size-4" /> Export CSV
              </a>
            )}
            {canIo && canEdit && (
              <Link href="/admin/clients/import" className={linkBtn}>
                <Upload aria-hidden className="size-4" /> Import CSV
              </Link>
            )}
            {canEdit && (
              <Link
                href="/admin/clients/new"
                className="inline-flex min-h-11 items-center gap-2 rounded-pill bg-green px-4 text-[15px] font-semibold text-white hover:bg-green-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
              >
                <Plus aria-hidden className="size-4" /> New client
              </Link>
            )}
          </div>
        }
      />
      <SavedViews
        views={views.map((v) => ({ ...v, mine: v.userId === user.id }))}
        currentQuery={query}
      />
      <form
        method="get"
        action="/admin/clients"
        aria-label="Filter clients"
        className="flex flex-wrap items-end gap-3 rounded-card-admin border border-line bg-surface p-3"
      >
        <label className={field}>
          Search
          <input
            name="q"
            defaultValue={f.q ?? ""}
            placeholder="Name, email, phone, #"
            className={`${sel} w-52`}
          />
        </label>
        <label className={field}>
          Type
          <select name="type" defaultValue={f.type ?? ""} className={sel}>
            <option value="">All types</option>
            {Object.entries(CLIENT_TYPE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          Status
          <select name="status" defaultValue={f.status ?? ""} className={sel}>
            <option value="">All statuses</option>
            {Object.entries(CLIENT_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          City
          <select name="city" defaultValue={f.city ?? ""} className={sel}>
            <option value="">All cities</option>
            {opts.cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          Plan
          <select name="plan" defaultValue={f.plan ?? ""} className={sel}>
            <option value="">Any</option>
            <option value="active">Has an active plan</option>
            <option value="none">No active plan</option>
            {["WEEKLY", "BIWEEKLY", "EVERY_4_WEEKS", "MONTHLY"].map((p) => (
              <option key={p} value={p}>
                {PLAN_LABEL[p]}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          Tag
          <select name="tag" defaultValue={f.tag ?? ""} className={sel}>
            <option value="">Any tag</option>
            {opts.tags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 text-[15px] font-semibold text-ink-2">
          <input
            type="checkbox"
            name="balance"
            value="1"
            defaultChecked={Boolean(f.balance)}
            className="size-5 accent-green"
          />{" "}
          Balance owing
        </label>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
        >
          Apply
        </button>
        {query && (
          <Link
            href="/admin/clients"
            className="inline-flex min-h-11 items-center px-2 text-[15px] font-semibold text-green underline"
          >
            Clear
          </Link>
        )}
      </form>
      <ClientsTable rows={rows} canEdit={canEdit} />
    </div>
  );
}
