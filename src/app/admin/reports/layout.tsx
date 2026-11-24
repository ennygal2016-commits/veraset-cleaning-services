import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { getCurrentUser, requirePermission } from "@/server/auth/current-user";

/** Reports: operational (reports.view) and financial (reports.financial) — each report checks its own. */
export default async function ReportsLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user || !(can(user, "reports.view") || can(user, "reports.financial")))
    await requirePermission("reports.view", { resource: "/admin/reports" });
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Reports"
        description="Revenue, sales, operations, client retention and finance. Every report exports to CSV and PDF and can be emailed on a schedule."
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Reports" }]}
      />
      {children}
    </div>
  );
}
