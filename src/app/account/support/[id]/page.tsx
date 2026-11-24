import Link from "next/link";
import { notFound } from "next/navigation";

import { cn } from "@/lib/utils";
import { fmtDate, PortalCard } from "@/components/portal/portal-ui";
import { TicketReply } from "@/components/portal/ticket-forms";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { requirePortal } from "@/server/services/portal/scope";
import { getTicket } from "@/server/services/portal/support";

export const metadata = { title: "Request" };

const AUTHOR: Record<string, string> = {
  CLIENT: "You",
  OFFICE: "Brightnest office",
  STAFF: "Your team",
  SYSTEM: "Brightnest",
};

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const scope = await requirePortal();
  const t = await getTicket(scope, (await params).id);
  if (!t) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ label: "Support", href: "/account/support" }, { label: `T-${t.number}` }]}
        title={t.subject}
        description={
          <>
            Opened {fmtDate(t.createdAt, { month: "long", day: "numeric" })}
            {t.job && (
              <>
                {" "}
                · about{" "}
                <Link
                  className="font-semibold text-green underline"
                  href={`/account/bookings/${t.job.id}`}
                >
                  J-{t.job.number}
                </Link>
              </>
            )}
          </>
        }
        actions={<StatusChip kind="ticket" status={t.status.toLowerCase() as "open"} />}
      />
      <PortalCard title="Conversation" className="max-w-3xl">
        <ol className="flex flex-col gap-4">
          {t.messages.map((m) => (
            <li
              key={m.id}
              className={cn(
                "rounded-option px-4 py-3",
                m.authorType === "CLIENT" ? "ml-8 bg-green-tint" : "mr-8 bg-ground",
              )}
            >
              <p className="text-sm font-semibold text-ink">
                {m.authorType === "CLIENT" && !m.mine ? "Your colleague" : AUTHOR[m.authorType]} ·{" "}
                <span className="font-normal text-ink-muted">
                  {fmtDate(m.createdAt, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
              </p>
              <p className="mt-1 whitespace-pre-line text-ink">{m.body}</p>
              {m.attachments.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {m.attachments.map((a) => (
                    <li key={a.url}>
                      <a
                        href={a.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-semibold text-green underline"
                      >
                        {a.name}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
        <div className="mt-6 border-t border-line pt-5">
          {t.status === "CLOSED" ? (
            <p className="text-ink-2">
              This request is closed.{" "}
              <Link href="/account/support/new" className="font-semibold text-green underline">
                Open a new one
              </Link>
            </p>
          ) : (
            <TicketReply ticketId={t.id} />
          )}
        </div>
      </PortalCard>
    </div>
  );
}
