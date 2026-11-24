/** Select options shared by the inventory screens. */
import "server-only";

import { db } from "@/server/db";

export async function inventoryOptions() {
  const [items, locations, staff, suppliers, teams, services] = await Promise.all([
    db.inventoryItem.findMany({
      where: { active: true, deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, unit: true, unitCostCents: true, supplierId: true },
    }),
    db.stockLocation.findMany({
      where: { active: true },
      orderBy: [{ type: "desc" }, { name: "asc" }],
      select: { id: true, name: true, type: true },
    }),
    db.staff.findMany({
      where: { deletedAt: null, status: { in: ["ACTIVE", "ONBOARDING", "ON_LEAVE"] } },
      orderBy: { firstName: "asc" },
      select: { id: true, firstName: true, lastName: true },
    }),
    db.supplier.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.team.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.service.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  return {
    items,
    locations,
    staff: staff.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}` })),
    suppliers,
    teams,
    services,
  };
}
