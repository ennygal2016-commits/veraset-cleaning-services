import { fmtDate, PortalCard } from "@/components/portal/portal-ui";
import { NewTicketForm } from "@/components/portal/ticket-forms";
import { PageHeader } from "@/components/ui/page-header";
import { requirePortal } from "@/server/services/portal/scope";
import { PORTAL_TICKET_TYPES, recentJobsForTickets } from "@/server/services/portal/support";

export const metadata = { title: "New request" };

export default async function NewTicketPage({
  searchParams,
}: {
  searchParams: Promise<{ job?: string }>;
}) {
  const scope = await requirePortal();
  const jobs = await recentJobsForTickets(scope);
  const wanted = (await searchParams).job;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ label: "Support", href: "/account/support" }, { label: "New request" }]}
        title="How can we help?"
      />
      <PortalCard title="Your request" className="max-w-3xl">
        <NewTicketForm
          types={PORTAL_TICKET_TYPES}
          defaultJob={jobs.some((j) => j.id === wanted) ? wanted : undefined}
          jobs={jobs.map((j) => ({
            id: j.id,
            label: `J-${j.number} · ${fmtDate(j.windowStart, { month: "short", day: "numeric" })} · ${j.service.name}`,
          }))}
        />
      </PortalCard>
    </div>
  );
}
