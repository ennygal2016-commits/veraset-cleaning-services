import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText } from "lucide-react";

import { MOVEMENT_LABEL } from "@/lib/inventory";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { ItemForm } from "@/components/admin/inventory/item-form";
import { MovementDialog } from "@/components/admin/inventory/movement-dialog";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { itemDetail } from "@/server/services/inventory/catalog";
import { inventoryOptions } from "@/server/services/inventory/options";

export const metadata = { title: "Supply item" };
const at = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
const card = "flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4";

/** Item detail (or /new): details + SDS, stock per location, movement history. */
export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("inventory.view", { resource: "/admin/inventory" });
  const { id } = await params;
  const isNew = id === "new";
  const [item, opts, categories] = await Promise.all([
    isNew ? null : itemDetail(id),
    inventoryOptions(),
    db.inventoryItem.findMany({ distinct: ["category"], select: { category: true } }),
  ]);
  if (!isNew && !item) notFound();
  const edit = can(user, "inventory.edit");
  const values = item
    ? {
        id: item.id,
        sku: item.sku,
        name: item.name,
        category: item.category,
        unit: item.unit,
        unitCost: (item.unitCostCents / 100).toFixed(2),
        reorderPoint: String(item.reorderPoint),
        reorderQty: String(item.reorderQty),
        supplierId: item.supplierId ?? "",
        sdsUrl: item.sdsUrl ?? "",
        active: item.active,
        sdsName: item.sdsName,
      }
    : {
        sku: "",
        name: "",
        category: "",
        unit: "",
        unitCost: "",
        reorderPoint: "0",
        reorderQty: "0",
        supplierId: "",
        sdsUrl: "",
        active: true,
        sdsName: null,
      };
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section aria-labelledby="item-h" className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="item-h" className="font-display text-xl font-bold text-ink">
            {item ? item.name : "New item"}
          </h2>
          {item?.sdsHref && (
            <a
              href={item.sdsHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1 font-semibold text-green underline"
            >
              <FileText aria-hidden className="size-4" /> Safety Data Sheet
            </a>
          )}
        </div>
        <ItemForm
          values={values}
          suppliers={opts.suppliers}
          categories={categories.map((c) => c.category)}
          canEdit={edit}
        />
      </section>
      {item && (
        <div className="flex flex-col gap-5">
          <section aria-labelledby="lv-h" className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="lv-h" className="font-display text-lg font-bold text-ink">
                Stock by location
              </h2>
              {edit && (
                <MovementDialog
                  items={opts.items}
                  locations={opts.locations}
                  staff={opts.staff}
                  itemId={item.id}
                  label="Move stock"
                />
              )}
            </div>
            <ul className="flex flex-col divide-y divide-line text-[15px]">
              {item.levels.map((l) => (
                <li key={l.locationId} className="flex justify-between py-2">
                  <span>{l.location.name}</span>
                  <span className="font-semibold tabular-nums">{l.quantity}</span>
                </li>
              ))}
              {!item.levels.length && <li className="py-2 text-ink-2">No stock recorded yet.</li>}
            </ul>
          </section>
          <section aria-labelledby="mv-h" className={card}>
            <h2 id="mv-h" className="font-display text-lg font-bold text-ink">
              Movements
            </h2>
            <ol className="flex flex-col divide-y divide-line text-[15px]">
              {item.movements.map((m) => (
                <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <span>
                    <span className="font-semibold">{MOVEMENT_LABEL[m.reason] ?? m.reason}</span> ·{" "}
                    {m.location.name}
                    {m.staff && ` · ${m.staff.firstName} ${m.staff.lastName}`}
                    {m.job && (
                      <>
                        {" "}
                        ·{" "}
                        <Link href={`/admin/jobs/${m.job.id}`} className="underline">
                          J-{m.job.number}
                        </Link>
                      </>
                    )}
                    {m.purchaseOrder && (
                      <>
                        {" "}
                        ·{" "}
                        <Link
                          href={`/admin/inventory/purchase-orders/${m.purchaseOrder.id}`}
                          className="underline"
                        >
                          {m.purchaseOrder.number}
                        </Link>
                      </>
                    )}
                    {m.note && <span className="block text-sm text-ink-2">{m.note}</span>}
                  </span>
                  <span className="text-right">
                    <span
                      className={cn(
                        "font-semibold tabular-nums",
                        m.quantity < 0 ? "text-coral" : "text-green-dark",
                      )}
                    >
                      {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                    </span>
                    <span className="block text-xs text-ink-muted">
                      {at(m.occurredAt)}
                      {m.unitCostCents ? ` · ${formatCents(m.unitCostCents)}` : ""}
                    </span>
                  </span>
                </li>
              ))}
              {!item.movements.length && <li className="py-2 text-ink-2">No movements yet.</li>}
            </ol>
          </section>
        </div>
      )}
    </div>
  );
}
