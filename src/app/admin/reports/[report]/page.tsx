import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarClock, Download, FileText } from "lucide-react";

import { AdSpendForm } from "@/components/admin/reports/ad-spend-form";
import { RefreshDataButton } from "@/components/admin/reports/refresh-button";
import { ReportFilters } from "@/components/admin/reports/report-filters";
import { ReportView } from "@/components/admin/reports/report-view";
import { LEAD_SOURCES, REPORT_BY_KEY } from "@/lib/reports/registry";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { filterOptions, runReport } from "@/server/services/reports";

type Props = {
  params: Promise<{ report: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ params }: Props) {
  return { title: REPORT_BY_KEY.get((await params).report)?.title ?? "Report" };
}

const btn =
  "inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-green";

export default async function ReportPage({ params, searchParams }: Props) {
  const { report } = await params;
  const def = REPORT_BY_KEY.get(report);
  if (!def) notFound();
  const user = await requirePermission(def.permission, { resource: `/admin/reports/${report}` });
  const sp = await searchParams;
  const [run, dynamic] = await Promise.all([
    runReport({ key: report, params: sp, viewer: user }),
    filterOptions(),
  ]);
  if (!run.ok) notFound();
  const qs = new URLSearchParams({
    preset: run.range.preset,
    from: run.range.from,
    to: run.range.to,
    ...run.filters,
  }).toString();
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/admin/reports" className="text-sm font-semibold text-green underline">
            All reports
          </Link>
          <h2 className="mt-1 font-display text-2xl font-bold text-ink">{run.result.title}</h2>
          <p className="text-ink-2" data-testid="report-subtitle">
            {run.result.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Route handlers: plain links so the browser downloads the file. */}
          <a href={`/admin/reports/${report}/export?format=csv&${qs}`} className={btn} download>
            <Download aria-hidden className="size-4" /> CSV
          </a>
          <a href={`/admin/reports/${report}/export?format=pdf&${qs}`} className={btn} download>
            <FileText aria-hidden className="size-4" /> PDF
          </a>
          <Link
            href={`/admin/reports/schedules?report=${report}&${new URLSearchParams(run.filters).toString()}`}
            className={btn}
          >
            <CalendarClock aria-hidden className="size-4" /> Schedule
          </Link>
          {report === "retention" && <RefreshDataButton />}
        </div>
      </div>
      <ReportFilters
        action={`/admin/reports/${report}`}
        preset={run.range.preset}
        from={run.range.from}
        to={run.range.to}
        filters={def.filters}
        values={run.filters}
        dynamic={dynamic}
        asOfToday={def.asOfToday}
      />
      <ReportView r={run.result} />
      {report === "leads" && can(user, "leads.edit") && (
        <AdSpendForm sources={LEAD_SOURCES} defaultMonth={run.range.to.slice(0, 7)} />
      )}
    </div>
  );
}
