import { InventoryTabs } from "@/components/admin/inventory/inventory-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/server/auth/current-user";

/** Inventory & keys: stock, supply requests, purchase orders, equipment, key register, cost per job. */
export default async function InventoryLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("inventory.view", { resource: "/admin/inventory" });
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Inventory & keys"
        description="Supplies by location, requests from cleaners, ordering, equipment and the client key register."
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Inventory & keys" }]}
      />
      <InventoryTabs />
      {children}
    </div>
  );
}
