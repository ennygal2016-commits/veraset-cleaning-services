import { QualityTabs } from "@/components/admin/quality/quality-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/server/auth/current-user";

/** Quality control: overview, checklist templates, inspections, incidents. */
export default async function QualityLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("quality.view", { resource: "/admin/quality" });
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Quality control"
        description="Checklists, supervisor inspections, re-cleans and incidents."
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Quality control" }]}
      />
      <QualityTabs />
      {children}
    </div>
  );
}
