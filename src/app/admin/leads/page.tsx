import { forbidden } from "next/navigation";

import { KanbanBoard } from "@/components/admin/leads/kanban-board";
import { LeadDetailPanel } from "@/components/admin/leads/lead-detail";
import { LeadDrawer } from "@/components/admin/leads/lead-drawer";
import { filterQuery, LeadsToolbar } from "@/components/admin/leads/leads-toolbar";
import { LeadsTable } from "@/components/admin/leads/leads-table";
import { NewLeadSheet } from "@/components/admin/leads/new-lead-sheet";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import {
  getBoard,
  getLeadDetail,
  getTable,
  leadName,
  leadOwners,
  parseLeadFilters,
  walkthroughAssignees,
} from "@/server/services/crm/leads";
import { leadTemplates } from "@/server/services/crm/lead-messages";

export const metadata = { title: "Leads & quotes" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function LeadsPage({ searchParams }: { searchParams: SP }) {
  const user = await requirePermission("leads.view", { resource: "/admin/leads" });
  const sp = await searchParams;
  const f = parseLeadFilters(sp);
  const canHiring = can(user, "staff.view");
  if (f.pipeline === "HIRING" && !canHiring) forbidden();
  const view = sp.view === "table" ? "table" : "board";
  const canEdit = can(user, "leads.edit");
  const baseQuery = filterQuery({ ...f, view });
  const hrefFor = (id: string) => `/admin/leads?${baseQuery ? `${baseQuery}&` : ""}lead=${id}`;
  const leadId = typeof sp.lead === "string" ? sp.lead : null;

  const [owners, services, columns, rows, lead] = await Promise.all([
    leadOwners(),
    db.service.findMany({
      where: { active: true, deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    view === "board" ? getBoard(f) : null,
    view === "table" ? getTable(f) : null,
    leadId ? getLeadDetail(leadId) : null,
  ]);
  const showLead = lead && (lead.pipeline !== "HIRING" || canHiring) ? lead : null;
  const [templates, assignees, quoteTemplates] = showLead
    ? await Promise.all([
        leadTemplates(showLead.id, user),
        walkthroughAssignees(),
        db.quoteTemplate.findMany({
          where: { active: true, deletedAt: null },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        }),
      ])
    : [[], [], []];
  const openCount = columns
    ? columns.filter((c) => !["WON", "LOST"].includes(c.status)).reduce((s, c) => s + c.count, 0)
    : null;
  const openValue = columns
    ? columns
        .filter((c) => !["WON", "LOST"].includes(c.status))
        .reduce((s, c) => s + c.valueCents, 0)
    : null;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={f.pipeline === "HIRING" ? "Hiring pipeline" : "Leads & quotes"}
        description={
          openCount != null
            ? `${openCount} open ${f.pipeline === "HIRING" ? "applicant" : "lead"}${openCount === 1 ? "" : "s"}${f.pipeline === "SALES" && openValue ? ` · ${new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }).format(openValue / 100)} in the pipeline` : ""}`
            : `${rows?.length ?? 0} ${f.pipeline === "HIRING" ? "applicants" : "leads"}${rows && rows.length >= 500 ? " (first 500 — narrow the filters or export)" : ""}`
        }
        actions={
          canEdit && f.pipeline === "SALES" ? <NewLeadSheet services={services} /> : undefined
        }
      />
      <LeadsToolbar f={f} view={view} owners={owners} canHiring={canHiring} />
      {columns && (
        <KanbanBoard
          columns={columns}
          pipeline={f.pipeline}
          baseQuery={baseQuery}
          canEdit={canEdit}
        />
      )}
      {rows && <LeadsTable rows={rows} pipeline={f.pipeline} hrefFor={hrefFor} />}
      {leadId && !showLead && (
        <p role="alert" className="text-coral">
          That lead wasn&apos;t found.
        </p>
      )}
      {showLead && (
        <LeadDrawer
          closeHref={`/admin/leads${baseQuery ? `?${baseQuery}` : ""}`}
          title={leadName(showLead)}
          description="Lead details, actions and activity"
        >
          <LeadDetailPanel
            lead={showLead}
            owners={owners}
            assignees={assignees}
            templates={templates}
            quoteTemplates={quoteTemplates}
            canEdit={canEdit}
          />
        </LeadDrawer>
      )}
    </div>
  );
}
