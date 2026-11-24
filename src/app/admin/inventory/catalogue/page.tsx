import { LocationDialog, SupplierDialog } from "@/components/admin/inventory/catalogue-dialogs";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { inventoryOptions } from "@/server/services/inventory/options";

export const metadata = { title: "Suppliers & locations" };
const TYPE: Record<string, string> = { WAREHOUSE: "Warehouse", OFFICE: "Office", VAN: "Van" };

export default async function CataloguePage() {
  const user = await requirePermission("inventory.view", {
    resource: "/admin/inventory/catalogue",
  });
  const edit = can(user, "inventory.edit");
  const [suppliers, locations, opts] = await Promise.all([
    db.supplier.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      include: { _count: { select: { items: true } } },
    }),
    db.stockLocation.findMany({
      orderBy: [{ active: "desc" }, { type: "asc" }, { name: "asc" }],
      include: {
        staff: { select: { firstName: true, lastName: true } },
        _count: { select: { levels: { where: { quantity: { gt: 0 } } } } },
      },
    }),
    inventoryOptions(),
  ]);
  const teams = new Map(opts.teams.map((t) => [t.id, t.name]));
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section
        aria-labelledby="sup-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="sup-h" className="font-display text-lg font-bold text-ink">
            Suppliers
          </h2>
          {edit && <SupplierDialog />}
        </div>
        <ul className="flex flex-col divide-y divide-line">
          {suppliers.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 py-2 text-[15px]">
              <span>
                <span className="font-semibold">{s.name}</span>
                <span className="block text-sm text-ink-2">
                  {[s.contactName, s.email, s.phone].filter(Boolean).join(" · ") ||
                    "No contact details"}{" "}
                  · {s._count.items} item{s._count.items === 1 ? "" : "s"}
                </span>
              </span>
              {edit && <SupplierDialog supplier={s} />}
            </li>
          ))}
        </ul>
      </section>
      <section
        aria-labelledby="loc-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="loc-h" className="font-display text-lg font-bold text-ink">
            Stock locations
          </h2>
          {edit && <LocationDialog staff={opts.staff} teams={opts.teams} />}
        </div>
        <ul className="flex flex-col divide-y divide-line">
          {locations.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2 py-2 text-[15px]">
              <span>
                <span className="font-semibold">{l.name}</span>
                {!l.active && <span className="text-ink-muted"> (closed)</span>}
                <span className="block text-sm text-ink-2">
                  {TYPE[l.type]}
                  {l.staff ? ` · ${l.staff.firstName} ${l.staff.lastName}` : ""}
                  {l.teamId ? ` · ${teams.get(l.teamId) ?? "team"}` : ""} · {l._count.levels} item
                  {l._count.levels === 1 ? "" : "s"} in stock
                </span>
              </span>
              {edit && <LocationDialog location={l} staff={opts.staff} teams={opts.teams} />}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
