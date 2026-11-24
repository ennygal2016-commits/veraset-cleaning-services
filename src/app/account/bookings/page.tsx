import Link from "next/link";
import { CalendarDays } from "lucide-react";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { fmtDate } from "@/components/portal/portal-ui";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { bookAgainHref, listBookings } from "@/server/services/portal/bookings";
import { requirePortal } from "@/server/services/portal/scope";
import { formatWindow } from "@/server/services/pricing-time";

export const metadata = { title: "Bookings" };

export default async function BookingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const scope = await requirePortal();
  const tab = (await searchParams).tab === "past" ? "past" : "upcoming";
  const jobs = await listBookings(scope, tab);
  const tabs = [
    ["upcoming", "Upcoming"],
    ["past", "Past"],
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Bookings"
        actions={
          <Button asChild>
            <Link href="/book">Book a clean</Link>
          </Button>
        }
      />
      <nav aria-label="Booking lists" className="flex gap-2">
        {tabs.map(([key, label]) => (
          <Link
            key={key}
            href={key === "past" ? "/account/bookings?tab=past" : "/account/bookings"}
            aria-current={tab === key ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-pill px-5 font-semibold",
              tab === key ? "bg-ink text-on-ink" : "border border-line-strong bg-surface text-ink",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
      {jobs.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title={tab === "upcoming" ? "No upcoming cleans" : "No past cleans yet"}
          description="Booked cleans appear here."
          action={
            <Button asChild>
              <Link href="/book">Book a clean</Link>
            </Button>
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {jobs.map((j) => (
            <li
              key={j.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-surface p-5"
            >
              <div className="flex flex-col gap-1">
                <Link
                  href={`/account/bookings/${j.id}`}
                  className="font-display text-lg font-bold text-ink hover:underline"
                >
                  {fmtDate(j.windowStart, { weekday: "long", month: "long", day: "numeric" })}
                </Link>
                <p className="text-ink-2">
                  {formatWindow(j.windowStart, j.windowEnd)} · {j.service.name} ·{" "}
                  {j.property.label ?? j.property.line1}
                </p>
                <p className="text-sm text-ink-muted">
                  J-{j.number}
                  {j.plan ? " · Part of your plan" : ""}
                  {j.cancelReason ? ` · ${j.cancelReason}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <StatusChip kind="job" status={j.status.toLowerCase() as "confirmed"} />
                <span className="font-semibold text-ink tabular-nums">
                  {formatCents(j.totalCents)}
                </span>
                {tab === "past" && j.status !== "CANCELLED" && (
                  <Button asChild size="sm" variant="secondary">
                    <Link href={bookAgainHref(j)}>Book again</Link>
                  </Button>
                )}
                <Button asChild size="sm" variant="ghost">
                  <Link href={`/account/bookings/${j.id}`}>
                    Details<span className="sr-only"> for J-{j.number}</span>
                  </Link>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
