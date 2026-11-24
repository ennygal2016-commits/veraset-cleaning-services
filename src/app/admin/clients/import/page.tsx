import { ImportWizard } from "@/components/admin/clients/import-wizard";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/server/auth/current-user";

export const metadata = { title: "Import clients" };

export default async function ImportClientsPage() {
  await requirePermission("clients.export", { resource: "/admin/clients/import" });
  await requirePermission("clients.edit", { resource: "/admin/clients/import" });
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        breadcrumbs={[{ label: "Clients", href: "/admin/clients" }, { label: "Import" }]}
        title="Import clients from CSV"
        description="Map your columns, check the dry run, then import. Imported clients are tagged “imported”."
      />
      <ImportWizard />
    </div>
  );
}
