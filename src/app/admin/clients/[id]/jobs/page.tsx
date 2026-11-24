import Link from "next/link";

import { formatCents } from "@/lib/money";
import { PLAN_LABEL } from "@/lib/client-labels";
import { SimpleTable } from "@/components/admin/clients/simple-table";
import { StatusChip } from "@/components/ui/status-chip";
import { requirePermission } from "@/server/auth/current-user";
import { getJobs } from "@/server/services/clients/profile";
import { formatWindow } from "@/server/services/pricing-time";

export const metadata = { title: "Client jobs" };
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);

export default async function ClientJobs({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("clients.view", { resource: "/admin/clients" });
  const jobs = await getJobs((await params).id);
  return (
    <SimpleTable
      caption={`Jobs (${jobs.length})`}
      empty="No jobs yet."
      head={["Job", "Date", "Window", "Service", "Property", "Team", "Status", "Total", "Rating"]}
      rows={jobs.map((j) => [
        <Link
          key="n"
          href={`/admin/jobs/${j.id}`}
          className="font-semibold text-ink hover:underline"
        >
          J-{j.number}
        </Link>,
        day(j.windowStart),
        formatWindow(j.windowStart, j.windowEnd),
        <span key="s">
          {j.service.name}
          <span className="block text-xs text-ink-muted">{PLAN_LABEL[j.frequency]}</span>
        </span>,
        j.property.label ?? j.property.line1,
        j.assignments.map((a) => a.staff.preferredName ?? a.staff.firstName).join(", ") || (
          <span key="u" className="text-coral">
            Unassigned
          </span>
        ),
        <StatusChip key="st" kind="job" status={j.status.toLowerCase() as never} />,
        <span key="t" className="tabular-nums">
          {formatCents(j.totalCents)}
        </span>,
        j.rating ? `${j.rating}/5` : "—",
      ])}
    />
  );
}
