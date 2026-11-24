import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { DayBoardView } from "@/components/admin/schedule/day-board";
import { MapView } from "@/components/admin/schedule/map-view";
import { AutoAssign, PublishBar } from "@/components/admin/schedule/schedule-actions";
import { MonthView, WeekBoardView } from "@/components/admin/schedule/week-month";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { mondayOf } from "@/server/services/dashboard-periods";
import { draftCount } from "@/server/services/dispatch";
import { addDaysYmd, torontoYmd } from "@/server/services/pricing-time";
import {
  getDayBoard,
  getMapData,
  getMonthCounts,
  getWeekBoard,
} from "@/server/services/schedule-board";

export const metadata = { title: "Schedule & dispatch" };

const VIEWS = ["day", "week", "month", "map"] as const;
type View = (typeof VIEWS)[number];
const fmt = (ymd: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", ...o }).format(new Date(`${ymd}T12:00:00Z`));

export default async function SchedulePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; view?: string }>;
}) {
  const user = await requirePermission("schedule.view", { resource: "/admin/schedule" });
  const sp = await searchParams;
  const ymd = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : torontoYmd(new Date());
  const view: View = (VIEWS as readonly string[]).includes(sp.view ?? "")
    ? (sp.view as View)
    : "day";
  const canEdit = can(user, "schedule.edit");
  const step = view === "week" ? 7 : view === "month" ? 30 : 1;
  const href = (o: { date?: string; view?: View }) =>
    `/admin/schedule?date=${o.date ?? ymd}${(o.view ?? view) !== "day" ? `&view=${o.view ?? view}` : ""}`;
  const title =
    view === "week"
      ? `Week of ${fmt(mondayOf(ymd), { month: "long", day: "numeric" })}`
      : view === "month"
        ? fmt(ymd, { month: "long", year: "numeric" })
        : fmt(ymd, { weekday: "long", month: "long", day: "numeric" });

  const [day, week, month, map, drafts] = await Promise.all([
    view === "day" ? getDayBoard(ymd) : null,
    view === "week" ? getWeekBoard(ymd) : null,
    view === "month" ? getMonthCounts(ymd) : null,
    view === "map" ? getMapData(ymd) : null,
    draftCount(),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-[28px] leading-tight font-bold text-ink">Schedule</h1>
          <nav aria-label="Date" className="flex items-center gap-1">
            <Link
              href={href({ date: addDaysYmd(ymd, -step) })}
              aria-label="Previous"
              className="grid size-11 place-items-center rounded-full hover:bg-neutral-tint focus-visible:outline-2 focus-visible:outline-green"
            >
              <ChevronLeft aria-hidden className="size-5" />
            </Link>
            <form method="get" action="/admin/schedule" className="flex items-center gap-2">
              {view !== "day" && <input type="hidden" name="view" value={view} />}
              <label className="sr-only" htmlFor="date">
                Date
              </label>
              <input
                id="date"
                type="date"
                name="date"
                defaultValue={ymd}
                className="min-h-11 rounded-input border border-line-strong bg-surface px-3 text-[15px]"
              />
              <button
                type="submit"
                className="min-h-11 rounded-pill border border-line-strong px-3 text-sm font-semibold hover:border-ink"
              >
                Go
              </button>
            </form>
            <Link
              href={href({ date: addDaysYmd(ymd, step) })}
              aria-label="Next"
              className="grid size-11 place-items-center rounded-full hover:bg-neutral-tint focus-visible:outline-2 focus-visible:outline-green"
            >
              <ChevronRight aria-hidden className="size-5" />
            </Link>
            <Link
              href={href({ date: torontoYmd(new Date()) })}
              className="ml-1 min-h-11 content-center rounded-pill px-3 text-sm font-semibold text-green underline"
            >
              Today
            </Link>
          </nav>
          <p className="text-[15px] font-semibold text-ink-2">{title}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <nav
            aria-label="View"
            className="inline-flex rounded-pill border border-line bg-surface p-1"
          >
            {VIEWS.map((v) => (
              <Link
                key={v}
                href={href({ view: v })}
                aria-current={view === v ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-10 items-center rounded-pill px-4 text-sm font-semibold capitalize",
                  view === v ? "bg-ink text-on-ink" : "text-ink-2 hover:text-ink",
                )}
              >
                {v}
              </Link>
            ))}
          </nav>
          {canEdit && view === "day" && <AutoAssign ymd={ymd} />}
          {canEdit && <PublishBar drafts={drafts} />}
        </div>
      </header>
      {day && (
        <>
          <p className="text-sm text-ink-2">
            {day.totals.jobs} job{day.totals.jobs === 1 ? "" : "s"} ·{" "}
            <span className={day.totals.unassigned ? "font-semibold text-coral" : ""}>
              {day.totals.unassigned} unassigned
            </span>{" "}
            ·{" "}
            <span className={day.totals.conflicts ? "font-semibold text-coral" : ""}>
              {day.totals.conflicts} with conflicts
            </span>{" "}
            · yellow = draft until published
          </p>
          <DayBoardView board={day} canEdit={canEdit} />
        </>
      )}
      {week && <WeekBoardView week={week} canEdit={canEdit} />}
      {month && <MonthView month={month} />}
      {map && <MapView data={map} />}
    </div>
  );
}
