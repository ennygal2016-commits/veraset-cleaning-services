import Link from "next/link";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { EquipmentDialog } from "@/components/admin/inventory/equipment-dialog";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { inventoryOptions } from "@/server/services/inventory/options";
import { listEquipment } from "@/server/services/inventory/purchasing";

export const metadata = { title: "Equipment" };
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);
const STATUS: Record<string, { label: string; cls: string }> = {
  AVAILABLE: { label: "Available", cls: "bg-green-tint text-green-dark" },
  ISSUED: { label: "Issued", cls: "bg-blue-tint text-blue" },
  IN_REPAIR: { label: "In repair", cls: "bg-sun-tint text-sun-ink" },
  RETIRED: { label: "Retired", cls: "bg-neutral-tint text-ink-2" },
};
type Log = { date: string; note: string; costCents?: number };

export default async function EquipmentPage() {
  const user = await requirePermission("inventory.view", {
    resource: "/admin/inventory/equipment",
  });
  const edit = can(user, "inventory.edit");
  const [rows, opts] = await Promise.all([listEquipment(), edit ? inventoryOptions() : null]);
  return (
    <div className="flex flex-col gap-4">
      {edit && opts && (
        <div className="flex justify-end">
          <EquipmentDialog staff={opts.staff} locations={opts.locations} />
        </div>
      )}
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((e) => {
          const log = (e.maintenanceLog as Log[] | null) ?? [];
          return (
            <li
              key={e.id}
              className="flex flex-col gap-2 rounded-card-admin border border-line bg-surface p-4"
              data-equipment={e.serialNumber}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-display text-lg font-bold text-ink">{e.name}</p>
                  <p className="text-sm text-ink-2">
                    {e.type} · S/N {e.serialNumber}
                  </p>
                </div>
                <span
                  className={cn(
                    "rounded-pill px-3 py-1 text-sm font-semibold whitespace-nowrap",
                    STATUS[e.status]?.cls,
                  )}
                >
                  {STATUS[e.status]?.label}
                </span>
              </div>
              <p className="text-[15px]">
                {e.holder ? (
                  <>
                    With{" "}
                    <Link href={`/admin/staff/${e.holder.id}`} className="underline">
                      {e.holder.firstName} {e.holder.lastName}
                    </Link>
                  </>
                ) : e.location ? (
                  `At ${e.location.name}`
                ) : (
                  "—"
                )}
              </p>
              <p className="text-sm text-ink-2">
                {e.purchasedOn ? `Bought ${day(e.purchasedOn)}` : "Purchase date unknown"}
                {e.costCents ? ` · ${formatCents(e.costCents)}` : ""}
                {e.lastServicedOn ? ` · serviced ${day(e.lastServicedOn)}` : ""}
              </p>
              {log.length > 0 && (
                <details className="text-sm">
                  <summary className="min-h-11 cursor-pointer content-center font-semibold text-ink-2">
                    Maintenance log ({log.length})
                  </summary>
                  <ul className="flex flex-col gap-1 pt-1 text-ink-2">
                    {log.map((l, i) => (
                      <li key={i}>
                        {l.date} · {l.note}
                        {l.costCents ? ` · ${formatCents(l.costCents)}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {edit && opts && (
                <EquipmentDialog
                  staff={opts.staff}
                  locations={opts.locations}
                  values={{
                    id: e.id,
                    serialNumber: e.serialNumber,
                    name: e.name,
                    type: e.type,
                    status: e.status,
                    holderStaffId: e.holderStaffId ?? "",
                    locationId: e.locationId ?? "",
                    purchasedOn: e.purchasedOn ? e.purchasedOn.toISOString().slice(0, 10) : "",
                    cost: e.costCents ? (e.costCents / 100).toFixed(2) : "",
                    notes: e.notes ?? "",
                  }}
                />
              )}
            </li>
          );
        })}
        {!rows.length && (
          <li className="rounded-card-admin border border-line bg-surface p-8 text-center text-ink-2">
            No equipment yet.
          </li>
        )}
      </ul>
    </div>
  );
}
