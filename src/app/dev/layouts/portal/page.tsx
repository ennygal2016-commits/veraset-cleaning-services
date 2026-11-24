import { CalendarDays, CreditCard, MessageSquare } from "lucide-react";

import { PortalLayout } from "@/components/portal/portal-layout";
import { Avatar, AvatarFallback, AvatarGroup } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";

const user = { name: "Priya Shah", email: "priya@example.com" };

export default function PortalPreview() {
  return (
    <PortalLayout user={user} activePath="/account">
      <div className="flex flex-col gap-8">
        <PageHeader title="Hi Priya" description="Here's what's coming up for 24 Lasalle Blvd." />
        <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <Card variant="ink" padding="lg">
            <div className="flex items-center justify-between gap-3">
              <p className="eyebrow text-on-ink-muted">Next clean</p>
              <StatusChip kind="job" status="confirmed" />
            </div>
            <div>
              <CardTitle className="text-3xl">Thu, Nov 20</CardTitle>
              <CardDescription className="mt-1">
                Arrival 9:00–11:00 am · Regular clean · Bi-weekly
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-ink-line pt-5">
              <div className="flex items-center gap-3">
                <AvatarGroup className="*:data-[slot=avatar]:ring-ink">
                  <Avatar size="sm" tone="sun">
                    <AvatarFallback>MA</AvatarFallback>
                  </Avatar>
                  <Avatar size="sm" tone="green">
                    <AvatarFallback>JR</AvatarFallback>
                  </Avatar>
                </AvatarGroup>
                <span className="text-sm text-on-ink-muted">Maria &amp; Jordan</span>
              </div>
              <div className="flex gap-2">
                <Button variant="outline-on-ink" size="sm">
                  Reschedule
                </Button>
                <Button variant="sun" size="sm">
                  Manage
                </Button>
              </div>
            </div>
          </Card>
          <div className="grid gap-5">
            <SummaryCard
              icon={CreditCard}
              title="Balance due"
              value="$0.00"
              note="Auto-pay is on · Visa 4242"
            />
            <SummaryCard
              icon={MessageSquare}
              title="Open tickets"
              value="None"
              note="Need something? Raise a ticket."
            />
          </div>
        </div>
        <Card variant="marketing">
          <div className="flex items-center gap-3">
            <CalendarDays aria-hidden className="size-5 text-green" />
            <CardTitle className="text-lg">Upcoming</CardTitle>
          </div>
          <ul className="divide-y divide-line">
            {["Thu, Nov 20", "Thu, Dec 4", "Thu, Dec 18"].map((d, i) => (
              <li key={d} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                <span className="font-semibold">{d}</span>
                <span className="text-sm text-ink-2">9:00–11:00 am · Regular clean</span>
                <StatusChip kind="job" status={i === 0 ? "confirmed" : "scheduled"} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </PortalLayout>
  );
}

function SummaryCard({
  icon: Icon,
  title,
  value,
  note,
}: {
  icon: typeof CreditCard;
  title: string;
  value: string;
  note: string;
}) {
  return (
    <Card>
      <div className="flex items-center gap-3">
        <span
          className="grid size-10 place-items-center rounded-xl bg-green-tint text-green"
          aria-hidden
        >
          <Icon className="size-5" />
        </span>
        <p className="text-sm font-medium text-ink-2">{title}</p>
      </div>
      <p className="font-display text-3xl font-bold">{value}</p>
      <p className="text-sm text-ink-muted">{note}</p>
    </Card>
  );
}
