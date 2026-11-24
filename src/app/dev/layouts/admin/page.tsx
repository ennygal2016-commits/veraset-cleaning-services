import { AlertTriangle, CalendarCheck, DollarSign, Star, UserX } from "lucide-react";

import { AdminLayout } from "@/components/admin/admin-layout";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { StatusChip } from "@/components/ui/status-chip";
import { formatShortDate } from "@/lib/dates";
import type { JOB_STATUSES } from "@/lib/status";

const user = { name: "Olivia Martin", email: "olivia@brightnest.ca", role: "Owner" };

const jobs: { time: string; client: string; team: string; status: keyof typeof JOB_STATUSES }[] = [
  { time: "8:00–10:00", client: "Priya Shah · New Sudbury", team: "Team A", status: "completed" },
  { time: "9:00–11:00", client: "Okafor Dental · Garson", team: "Team B", status: "in_progress" },
  { time: "10:00–12:00", client: "Sofia Rossi · Valley East", team: "Team C", status: "late" },
  { time: "12:00–14:00", client: "Liam Chen · Chelmsford", team: "Team A", status: "en_route" },
  { time: "14:00–16:00", client: "Aisha Khan · Lively", team: "Unassigned", status: "scheduled" },
];

export default function AdminPreview() {
  return (
    <AdminLayout user={user} today={formatShortDate()} unreadNotifications={3} activePath="/admin">
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Good morning, Olivia"
          description="18 jobs today · 2 need attention"
          actions={
            <Button variant="secondary" size="sm">
              View schedule
            </Button>
          }
        />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Revenue this week"
            value="$12,480"
            delta={8.2}
            deltaLabel="vs last week"
            icon={DollarSign}
          />
          <StatCard
            label="Bookings"
            value="64"
            delta={5}
            deltaLabel="vs last week"
            icon={CalendarCheck}
          />
          <StatCard
            label="Average rating"
            value="4.8"
            delta={0.4}
            deltaLabel="vs last month"
            icon={Star}
          />
          <StatCard
            label="Late check-ins"
            value="2"
            delta={-33}
            deltaLabel="vs last week"
            inverse
            icon={UserX}
          />
        </div>
        <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
          <Card variant="admin" padding="none" className="gap-0 overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <CardTitle className="text-lg">Today&apos;s jobs</CardTitle>
              <span className="text-sm text-ink-muted">5 of 18</span>
            </div>
            <ul className="divide-y divide-line">
              {jobs.map((j) => (
                <li
                  key={j.time}
                  className="grid grid-cols-[96px_1fr_auto] items-center gap-3 px-5 py-3.5 text-[15px] max-sm:grid-cols-[1fr_auto]"
                >
                  <span className="font-semibold tabular-nums max-sm:col-span-2">{j.time}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{j.client}</span>
                    <span className="block text-sm text-ink-muted">{j.team}</span>
                  </span>
                  <StatusChip kind="job" status={j.status} />
                </li>
              ))}
            </ul>
          </Card>
          <Card variant="admin">
            <div className="flex items-center gap-2.5">
              <AlertTriangle aria-hidden className="size-5 text-coral" />
              <CardTitle className="text-lg">Alerts</CardTitle>
            </div>
            <ul className="flex flex-col gap-3 text-[15px]">
              <li className="rounded-xl bg-coral-tint px-4 py-3 text-coral">
                Team C late check-in · Sofia Rossi (22 min)
              </li>
              <li className="rounded-xl bg-sun-tint px-4 py-3 text-sun-ink">
                1 job unassigned · 2:00 pm Toronto
              </li>
              <li className="rounded-xl bg-blue-tint px-4 py-3 text-blue">
                3 invoices overdue · $642 total
              </li>
            </ul>
          </Card>
        </div>
      </div>
    </AdminLayout>
  );
}
