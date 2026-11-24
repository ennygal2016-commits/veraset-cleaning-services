import Link from "next/link";
import dynamic from "next/dynamic";
import { BriefcaseBusiness, DollarSign, Sparkles, Star } from "lucide-react";

import { formatCents } from "@/lib/money";
import {
  AttentionList,
  LeadFunnel,
  Panel,
  RangeToggle,
} from "@/components/admin/dashboard/dashboard-parts";
import { TodayJobs } from "@/components/admin/dashboard/today-jobs";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/server/auth/current-user";
import { getDashboard, type Kpi } from "@/server/services/dashboard";
import type { RangeKind } from "@/server/services/dashboard-periods";

const RevenueChart = dynamic(
  () => import("@/components/admin/dashboard/revenue-chart").then((m) => m.RevenueChart),
  {
    loading: () => <div className="h-56 animate-pulse rounded-lg bg-admin-ground" aria-hidden />,
  },
);

export const metadata = { title: "Dashboard" };

const ICONS = {
  revenue: DollarSign,
  jobs: BriefcaseBusiness,
  leads: Sparkles,
  rating: Star,
} as const;
const VS = { today: "vs yesterday", week: "vs last week", month: "vs last month" } as const;

function kpiValue(k: Kpi) {
  if (k.format === "cents") return formatCents(k.value);
  if (k.format === "rating") return k.value ? `${k.value.toFixed(1)} / 5` : "—";
  return k.value.toLocaleString("en-CA");
}

function greeting(now: Date) {
  const h = Number(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      hour: "numeric",
      hourCycle: "h23",
    }).format(now),
  );
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default async function AdminHome({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const user = await requirePermission("dashboard.view", { resource: "/admin" });
  const raw = (await searchParams).range;
  const range: RangeKind = raw === "week" || raw === "month" ? raw : "today";
  const d = await getDashboard(range);
  const first = user.name?.split(" ")[0] ?? "there";
  const high = d.attention.filter((a) => a.severity === "high").length;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[30px] leading-tight font-bold text-ink">
            {greeting(new Date())}, {first}
          </h1>
          <p className="mt-1 text-ink-2">
            {d.jobsToday} job{d.jobsToday === 1 ? "" : "s"} today ·{" "}
            <a
              href="#needs-attention"
              className={high ? "font-semibold text-coral underline" : "underline"}
            >
              {d.attention.length} item{d.attention.length === 1 ? "" : "s"} need
              {d.attention.length === 1 ? "s" : ""} attention
            </a>
          </p>
        </div>
        <RangeToggle range={range} />
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {d.kpis.map((k) => (
          <StatCard
            key={k.key}
            label={k.label}
            value={kpiValue(k)}
            icon={ICONS[k.key]}
            delta={k.delta ?? undefined}
            deltaSuffix={k.format === "rating" ? "" : "%"}
            deltaLabel={VS[range]}
            hint={k.hint}
          />
        ))}
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel
          title="Today's jobs"
          action={
            <Link href="/admin/schedule" className="text-sm font-semibold text-green">
              Open schedule
            </Link>
          }
        >
          <TodayJobs initial={d.todayJobs} />
        </Panel>
        <div id="needs-attention" className="scroll-mt-24">
          <Panel
            title="Needs attention"
            action={
              <span className="rounded-pill bg-coral-tint px-2.5 py-0.5 text-sm font-semibold text-coral">
                {d.attention.length}
              </span>
            }
          >
            <AttentionList items={d.attention} />
          </Panel>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Panel
          title="Revenue, last 8 weeks"
          action={
            <Link href="/admin/reports" className="text-sm font-semibold text-green">
              Reports
            </Link>
          }
        >
          <RevenueChart weeks={d.revenueWeeks} />
        </Panel>
        <Panel
          title="Lead funnel"
          action={
            <Link href="/admin/leads" className="text-sm font-semibold text-green">
              Pipeline
            </Link>
          }
        >
          <LeadFunnel stages={d.funnel} />
        </Panel>
      </div>
      <p className="text-xs text-ink-muted">
        Figures refresh every minute · generated{" "}
        {new Date(d.generatedAt).toLocaleTimeString("en-CA", {
          timeZone: "America/Toronto",
          hour: "numeric",
          minute: "2-digit",
        })}
      </p>
    </div>
  );
}
