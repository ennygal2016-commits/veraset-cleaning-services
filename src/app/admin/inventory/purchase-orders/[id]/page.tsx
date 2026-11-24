import Link from "next/link";
import { notFound } from "next/navigation";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { PurchaseOrderActions } from "@/components/admin/inventory/po-forms";
import { PO_STATUS } from "@/components/admin/inventory/po-status";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { purchaseOrderDetail } from "@/server/services/inventory/purchasing";

export const metadata = { title: "Purchase order" };
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);

export default async function PurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("inventory.view", {
    resource: "/admin/inventory/purchase-orders",
  });
  const po = await purchaseOrderDetail((await params).id);
  if (!po) notFound();
  const locations = await db.stockLocation.findMany({
    where: { active: true, type: { not: "VAN" } },
    orderBy: [{ type: "asc" }, { name: "asc" }],
    select: { id: true, name: true },
  });
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <section
        aria-labelledby="po-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="po-h" className="font-display text-2xl font-bold text-ink">
            {po.number}
          </h2>
          <span
            className={cn(
              "rounded-pill px-3 py-1 text-sm font-semibold",
              PO_STATUS[po.status]?.cls,
            )}
            data-testid="po-status"
          >
            {PO_STATUS[po.status]?.label}
          </span>
        </div>
        <p className="text-[15px] text-ink-2">
          {po.supplier.name}
          {po.supplier.email ? ` · ${po.supplier.email}` : ""}
          {po.orderedAt ? ` · ordered ${day(po.orderedAt)}` : ""}
          {po.receivedAt ? ` · received ${day(po.receivedAt)}` : ""}
        </p>
        <table className="w-full text-[15px]">
          <caption className="sr-only">Order lines</caption>
          <thead>
            <tr className="border-b border-line text-left text-sm text-ink-2">
              <th className="py-2 font-semibold">Item</th>
              <th className="py-2 text-right font-semibold">Ordered</th>
              <th className="py-2 text-right font-semibold">Received</th>
              <th className="py-2 text-right font-semibold">Cost</th>
            </tr>
          </thead>
          <tbody>
            {po.lines.map((l) => (
              <tr key={l.id} className="border-b border-line">
                <td className="py-2">
                  <Link href={`/admin/inventory/${l.item.id}`} className="underline">
                    {l.item.name}
                  </Link>{" "}
                  <span className="text-xs text-ink-muted">{l.item.sku}</span>
                </td>
                <td className="py-2 text-right tabular-nums">{l.quantity}</td>
                <td
                  className={cn(
                    "py-2 text-right tabular-nums",
                    l.receivedQuantity >= l.quantity && "text-green-dark",
                  )}
                >
                  {l.receivedQuantity}
                </td>
                <td className="py-2 text-right tabular-nums">
                  {formatCents(l.quantity * l.unitCostCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-right font-semibold">Total before tax: {formatCents(po.totalCents)}</p>
        {po.notes && <p className="text-[15px] text-ink-2">{po.notes}</p>}
      </section>
      <section
        aria-label="Order actions"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        {can(user, "inventory.edit") && (
          <PurchaseOrderActions
            id={po.id}
            status={po.status}
            lines={po.lines.map((l) => ({
              id: l.id,
              name: l.item.name,
              quantity: l.quantity,
              receivedQuantity: l.receivedQuantity,
            }))}
            locations={locations}
          />
        )}
        {po.movements.length > 0 && (
          <>
            <h3 className="font-display text-base font-bold text-ink">Deliveries</h3>
            <ul className="flex flex-col gap-1 text-sm text-ink-2">
              {po.movements.map((m) => (
                <li key={m.id}>
                  {day(m.occurredAt)} · +{m.quantity} {m.item.name} → {m.location.name}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
