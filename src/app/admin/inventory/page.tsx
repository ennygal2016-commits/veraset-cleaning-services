import Link from "next/link";
import { FileText, Plus } from "lucide-react";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { MovementDialog } from "@/components/admin/inventory/movement-dialog";
import { nativeSelectClass as sel } from "@/components/admin/leads/native-select";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { stockOverview } from "@/server/services/inventory/catalog";
import { inventoryOptions } from "@/server/services/inventory/options";

export const metadata = { title: "Inventory" };

/** Stock matrix: items × locations, shelf stock vs reorder point, low-stock filter, movements. */
export default async function StockPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; low?: string }>;
}) {
  const user = await requirePermission("inventory.view", { resource: "/admin/inventory" });
  const sp = await searchParams;
  const edit = can(user, "inventory.edit");
  const [o, opts] = await Promise.all([
    stockOverview({ q: sp.q?.slice(0, 60), category: sp.category, low: sp.low === "1" }),
    edit ? inventoryOptions() : null,
  ]);
  const chip = (active: boolean) =>
    cn(
      "inline-flex min-h-11 items-center gap-2 rounded-pill border px-4 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
      active
        ? "border-ink bg-ink text-on-ink"
        : "border-line-strong bg-surface text-ink hover:border-ink",
    );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav aria-label="Stock filter" className="flex flex-wrap gap-2">
          <Link
            href="/admin/inventory"
            className={chip(sp.low !== "1")}
            aria-current={sp.low !== "1" ? "page" : undefined}
          >
            All items
          </Link>
          <Link
            href="/admin/inventory?low=1"
            className={chip(sp.low === "1")}
            aria-current={sp.low === "1" ? "page" : undefined}
          >
            Low stock{" "}
            <span
              className={cn("tabular-nums", sp.low === "1" ? "text-on-ink-muted" : "text-coral")}
            >
              {o.lowCount}
            </span>
          </Link>
        </nav>
        {edit && opts && (
          <div className="flex flex-wrap gap-2">
            <MovementDialog items={opts.items} locations={opts.locations} staff={opts.staff} />
            <Link
              href="/admin/inventory/new"
              className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
            >
              <Plus aria-hidden className="size-4" /> Add item
            </Link>
          </div>
        )}
      </div>
      <form method="get" className="flex flex-wrap items-end gap-3" aria-label="Search items">
        {sp.low === "1" && <input type="hidden" name="low" value="1" />}
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Search
          <input
            name="q"
            defaultValue={sp.q ?? ""}
            placeholder="Name or SKU"
            className={`${sel} w-56`}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Category
          <select name="category" defaultValue={sp.category ?? ""} className={sel}>
            <option value="">All</option>
            {o.categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
        >
          Apply
        </button>
      </form>
      <div className="overflow-x-auto rounded-card-admin border border-line bg-surface">
        <table className="w-full min-w-[820px] text-[15px]">
          <caption className="sr-only">
            Stock by location. Low stock compares warehouse and office stock with the reorder point;
            van stock is in use.
          </caption>
          <thead>
            <tr className="border-b border-line bg-admin-ground text-left text-sm text-ink-2">
              <th scope="col" className="px-4 py-3 font-semibold">
                Item
              </th>
              {o.locations.map((l) => (
                <th key={l.id} scope="col" className="px-3 py-3 text-right font-semibold">
                  {l.name}
                </th>
              ))}
              <th scope="col" className="px-3 py-3 text-right font-semibold">
                In stock
              </th>
              <th scope="col" className="px-3 py-3 text-right font-semibold">
                Reorder at
              </th>
            </tr>
          </thead>
          <tbody>
            {o.rows.map((i) => (
              <tr
                key={i.id}
                className="border-b border-line last:border-0"
                data-item={i.sku}
                data-low={i.low ? "true" : "false"}
              >
                <th scope="row" className="px-4 py-3 text-left font-normal">
                  <Link
                    href={`/admin/inventory/${i.id}`}
                    className="font-semibold text-ink underline"
                  >
                    {i.name}
                  </Link>
                  <span className="block text-xs text-ink-muted">
                    {i.sku} · {i.unit} · {formatCents(i.unitCostCents)}
                    {i.supplier ? ` · ${i.supplier.name}` : ""}
                    {(i.sdsKey || i.sdsUrl) && (
                      <span className="ml-1 inline-flex items-center gap-0.5 text-green-dark">
                        <FileText aria-hidden className="size-3" /> SDS
                      </span>
                    )}
                  </span>
                </th>
                {o.locations.map((l) => (
                  <td key={l.id} className="px-3 py-3 text-right tabular-nums">
                    {i.byLocation[l.id] ?? 0}
                  </td>
                ))}
                <td
                  className={cn(
                    "px-3 py-3 text-right font-semibold tabular-nums",
                    i.low && "text-coral",
                  )}
                >
                  {i.available}
                  {i.low && (
                    <span className="ml-1 rounded-pill bg-coral-tint px-2 py-0.5 text-xs">Low</span>
                  )}
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{i.reorderPoint || "—"}</td>
              </tr>
            ))}
            {!o.rows.length && (
              <tr>
                <td colSpan={o.locations.length + 3} className="px-4 py-8 text-center text-ink-2">
                  {sp.low === "1"
                    ? "Nothing is low. Stock levels look healthy."
                    : "No items match."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
