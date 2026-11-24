import { ClientForm, EMPTY_CLIENT } from "@/components/admin/clients/client-form";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/server/auth/current-user";

export const metadata = { title: "New client" };

export default async function NewClientPage() {
  await requirePermission("clients.edit", { resource: "/admin/clients/new" });
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <PageHeader
        breadcrumbs={[{ label: "Clients", href: "/admin/clients" }, { label: "New client" }]}
        title="New client"
        description="Add the property and contacts from the client's profile after saving."
      />
      <section className="rounded-card-admin border border-line bg-surface p-5">
        <ClientForm initial={EMPTY_CLIENT} />
      </section>
    </div>
  );
}
