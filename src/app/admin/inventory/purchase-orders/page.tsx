import Link from "next/link";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { PurchaseOrderForm } from "@/components/admin/inventory/po-forms";
import { PO_STATUS } from "@/components/admin/inventory/po-status";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { inventoryOptions } from "@/server/services/inventory/options";
import { listPurchaseOrders, reorderList } from "@/server/services/inventory/purchasing";

export const metadata = { title: "Purchase orders" };
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);

export default async function PurchaseOrdersPage() {
  const user = await requirePermission("inventory.view", {
    resource: "/admin/inventory/purchase-orders",
  });
  const edit = can(user, "inventory.edit");
  const [orders, opts, low] = await Promise.all([
    listPurchaseOrders(),
    edit ? inventoryOptions() : null,
    edit ? reorderList() : [],
  ]);
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <section
        aria-labelledby="po-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <h2 id="po-h" className="font-display text-lg font-bold text-ink">
          Orders
        </h2>
        <ul className="flex flex-col divide-y divide-line">
          {orders.map((o) => (
            <li
              key={o.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3 text-[15px]"
            >
              <span>
                <Link
                  href={`/admin/inventory/purchase-orders/${o.id}`}
                  className="font-semibold text-ink underline"
                >
                  {o.number}
                </Link>{" "}
                · {o.supplier.name} · {o._count.lines} line{o._count.lines === 1 ? "" : "s"} ·{" "}
                {formatCents(o.totalCents)}
                {o.expectedOn ? (
                  <span className="block text-sm text-ink-2">Needed by {day(o.expectedOn)}</span>
                ) : null}
              </span>
              <span
                className={cn(
                  "rounded-pill px-3 py-1 text-sm font-semibold",
                  PO_STATUS[o.status]?.cls,
                )}
              >
                {PO_STATUS[o.status]?.label}
              </span>
            </li>
          ))}
          {!orders.length && (
            <li className="py-6 text-center text-ink-2">No purchase orders yet.</li>
          )}
        </ul>
      </section>
      {edit && opts && (
        <section
          aria-labelledby="new-po-h"
          className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
        >
          <h2 id="new-po-h" className="font-display text-lg font-bold text-ink">
            New purchase order
          </h2>
          <p className="text-sm text-ink-2">
            Choosing a supplier fills in their low-stock items at the suggested quantity.
            {low.length
              ? ` ${low.length} item${low.length === 1 ? " is" : "s are"} low right now.`
              : ""}
          </p>
          <PurchaseOrderForm
            suppliers={opts.suppliers}
            items={opts.items}
            suggestions={low.map((l) => ({
              id: l.id,
              suggested: l.suggested,
              supplierId: l.supplierId,
            }))}
          />
        </section>
      )}
    </div>
  );
}
