import Link from "next/link";
import { notFound } from "next/navigation";
import { Construction } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/server/auth/current-user";
import type { Permission } from "@/server/auth/permissions";

/**
 * Placeholder for admin modules that later phases build. Dashboard alerts, search results and
 * notifications already link to their final URLs (/admin/jobs/:id, /admin/invoices/:id, …);
 * this keeps those links working until the real route exists (a real route always wins).
 */
const MODULES: Record<string, { name: string; phase: number; permission: Permission }> = {
  schedule: { name: "Schedule & dispatch", phase: 11, permission: "schedule.view" },
  leads: { name: "Leads & quotes", phase: 9, permission: "leads.view" },
  clients: { name: "Clients", phase: 10, permission: "clients.view" },
  jobs: { name: "Jobs", phase: 11, permission: "jobs.view" },
  staff: { name: "Staff & HR", phase: 12, permission: "staff.view" },
  timesheets: { name: "Timesheets & payroll", phase: 12, permission: "timesheets.view" },
  invoices: { name: "Invoices & payments", phase: 14, permission: "invoices.view" },
  quality: { name: "Quality control", phase: 15, permission: "quality.view" },
  support: { name: "Support inbox", phase: 15, permission: "support.view" },
  inventory: { name: "Inventory & keys", phase: 16, permission: "inventory.view" },
  marketing: { name: "Marketing & website", phase: 18, permission: "cms.view" },
  reports: { name: "Reports", phase: 19, permission: "reports.view" },
  settings: { name: "Settings", phase: 20, permission: "settings.view" },
  notifications: { name: "Notifications", phase: 17, permission: "admin.access" },
};

export const metadata = { title: "Coming soon" };

export default async function ModulePlaceholder({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await params;
  const mod = MODULES[slug[0] ?? ""];
  if (!mod) notFound();
  await requirePermission(mod.permission, { resource: `/admin/${slug.join("/")}` });
  const isRecord = slug.length > 1;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ label: "Dashboard", href: "/admin" }, { label: mod.name }]}
        title={mod.name}
      />
      <EmptyState
        icon={Construction}
        title={`${mod.name} arrives in Phase ${mod.phase}`}
        description={
          isRecord
            ? `This link opens the record (${slug.slice(1).join("/")}) once the module is built.`
            : "This module's screens are part of a later build phase."
        }
        action={
          <Button asChild variant="secondary">
            <Link href="/admin">Back to the dashboard</Link>
          </Button>
        }
      />
    </div>
  );
}
