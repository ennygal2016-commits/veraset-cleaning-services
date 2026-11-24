import Link from "next/link";
import { Download, KanbanSquare, Table2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { SOURCE_LABEL, STATUS_LABEL, type Pipeline } from "@/lib/pipeline";
import type { LeadFilters } from "@/server/services/crm/leads";

export const nativeSelect =
  "min-h-11 rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-green";

/** Query string for the current filters (+ overrides), without the drawer's `lead` param. */
export function filterQuery(
  f: LeadFilters & { view?: string },
  over: Record<string, string | undefined> = {},
) {
  const q = new URLSearchParams();
  const all: Record<string, string | undefined> = {
    pipeline: f.pipeline === "SALES" ? undefined : f.pipeline,
    view: f.view === "table" ? "table" : undefined,
    source: f.source,
    owner: f.owner,
    type: f.type,
    status: f.status,
    from: f.from,
    to: f.to,
    q: f.q,
    ...over,
  };
  for (const [k, v] of Object.entries(all)) if (v) q.set(k, v);
  return q.toString();
}

function Seg({
  items,
  label,
}: {
  items: { href: string; label: string; current: boolean; icon?: React.ReactNode }[];
  label: string;
}) {
  return (
    <nav aria-label={label} className="inline-flex rounded-pill border border-line bg-surface p-1">
      {items.map((i) => (
        <Link
          key={i.label}
          href={i.href}
          aria-current={i.current ? "page" : undefined}
          className={cn(
            "inline-flex min-h-10 items-center gap-1.5 rounded-pill px-4 text-sm font-semibold",
            i.current ? "bg-ink text-on-ink" : "text-ink-2 hover:text-ink",
          )}
        >
          {i.icon} {i.label}
        </Link>
      ))}
    </nav>
  );
}

export function LeadsToolbar({
  f,
  view,
  owners,
  canHiring,
}: {
  f: LeadFilters;
  view: "board" | "table";
  owners: { id: string; name: string | null }[];
  canHiring: boolean;
}) {
  const base = { ...f, view };
  const href = (over: Record<string, string | undefined>) =>
    `/admin/leads?${filterQuery(base, over)}`;
  const statuses = STATUS_LABEL[f.pipeline as Pipeline];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {canHiring && (
          <Seg
            label="Pipeline"
            items={[
              {
                href: href({ pipeline: undefined, source: undefined, status: undefined }),
                label: "Sales",
                current: f.pipeline === "SALES",
              },
              {
                href: href({
                  pipeline: "HIRING",
                  source: undefined,
                  status: undefined,
                  type: undefined,
                }),
                label: "Hiring",
                current: f.pipeline === "HIRING",
              },
            ]}
          />
        )}
        <Seg
          label="View"
          items={[
            {
              href: href({ view: undefined }),
              label: "Board",
              current: view === "board",
              icon: <KanbanSquare aria-hidden className="size-4" />,
            },
            {
              href: href({ view: "table" }),
              label: "Table",
              current: view === "table",
              icon: <Table2 aria-hidden className="size-4" />,
            },
          ]}
        />
        <a
          href={`/admin/leads/export?${filterQuery(base, { view: undefined })}`}
          className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
        >
          <Download aria-hidden className="size-4" /> Export CSV
        </a>
      </div>
      <form
        method="get"
        action="/admin/leads"
        className="flex flex-wrap items-end gap-3 rounded-card-admin border border-line bg-surface p-3"
        aria-label="Filter leads"
      >
        {f.pipeline !== "SALES" && <input type="hidden" name="pipeline" value={f.pipeline} />}
        {view === "table" && <input type="hidden" name="view" value="table" />}
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Search
          <input
            name="q"
            defaultValue={f.q ?? ""}
            placeholder="Name, company, email"
            className={cn(nativeSelect, "w-48")}
          />
        </label>
        {f.pipeline === "SALES" && (
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Source
            <select name="source" defaultValue={f.source ?? ""} className={nativeSelect}>
              <option value="">All sources</option>
              {Object.entries(SOURCE_LABEL)
                .filter(([k]) => k !== "CAREERS_FORM")
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Owner
          <select name="owner" defaultValue={f.owner ?? ""} className={nativeSelect}>
            <option value="">Anyone</option>
            <option value="none">Unassigned</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name ?? "Unnamed"}
              </option>
            ))}
          </select>
        </label>
        {f.pipeline === "SALES" && (
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Type
            <select name="type" defaultValue={f.type ?? ""} className={nativeSelect}>
              <option value="">All types</option>
              <option value="residential">Residential</option>
              <option value="commercial">Commercial</option>
            </select>
          </label>
        )}
        {view === "table" && (
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Stage
            <select name="status" defaultValue={f.status ?? ""} className={nativeSelect}>
              <option value="">All stages</option>
              {Object.entries(statuses).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
              {f.pipeline === "SALES" && <option value="WAITLIST">Waitlist</option>}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Created from
          <input type="date" name="from" defaultValue={f.from ?? ""} className={nativeSelect} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          to
          <input type="date" name="to" defaultValue={f.to ?? ""} className={nativeSelect} />
        </label>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
        >
          Apply
        </button>
        <Link
          href={`/admin/leads?${filterQuery({ pipeline: f.pipeline } as LeadFilters, { view: view === "table" ? "table" : undefined })}`}
          className="inline-flex min-h-11 items-center px-2 text-[15px] font-semibold text-green underline"
        >
          Clear
        </Link>
      </form>
    </div>
  );
}
