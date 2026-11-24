import Link from "next/link";

import { SimpleTable } from "@/components/admin/clients/simple-table";
import { StatusChip } from "@/components/ui/status-chip";
import { requirePermission } from "@/server/auth/current-user";
import { getTickets } from "@/server/services/clients/profile";

export const metadata = { title: "Client tickets" };
const when = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);

export default async function ClientTickets({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("clients.view", { resource: "/admin/clients" });
  const tickets = await getTickets((await params).id);
  const now = new Date();
  return (
    <SimpleTable
      caption={`Tickets (${tickets.length})`}
      empty="No support tickets."
      head={["Ticket", "Subject", "Type", "Priority", "Status", "Opened"]}
      rows={tickets.map((t) => {
        const breached =
          t.slaDueAt && t.slaDueAt < now && !["RESOLVED", "CLOSED"].includes(t.status);
        return [
          <Link
            key="n"
            href={`/admin/support/${t.id}`}
            className="font-semibold text-ink hover:underline"
          >
            T-{t.number}
          </Link>,
          t.subject,
          t.type.charAt(0) + t.type.slice(1).toLowerCase().replace(/_/g, " "),
          t.priority.charAt(0) + t.priority.slice(1).toLowerCase(),
          <StatusChip
            key="s"
            kind="ticket"
            status={(breached ? "breached" : t.status.toLowerCase()) as never}
          />,
          when(t.createdAt),
        ];
      })}
    />
  );
}
