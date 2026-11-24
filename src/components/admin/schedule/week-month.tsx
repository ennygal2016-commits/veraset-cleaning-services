"use client";

import * as React from "react";
import Link from "next/link";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";

import { cn } from "@/lib/utils";
import type { getMonthCounts, getWeekBoard } from "@/server/services/schedule-board";
import { assignAction, moveAction } from "@/server/actions/schedule";

import { DRAFT_BLOCK, isoAt, minuteOfDay, STATUS_BLOCK, timeRange } from "./board-utils";
import { boardAnnouncements, jobLabelFrom } from "./announcements";
import { ConflictDialog } from "./conflict-dialog";
import { useDispatch } from "./use-dispatch";

type Week = Awaited<ReturnType<typeof getWeekBoard>>;
type Month = Awaited<ReturnType<typeof getMonthCounts>>;
type Chip = Week["rows"][number]["cells"][number][number];
const dayLabel = (ymd: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", weekday: "short", day: "numeric" }).format(
    new Date(`${ymd}T12:00:00Z`),
  );

function WeekChip({ job, from, canEdit }: { job: Chip; from: string; canEdit: boolean }) {
  const movable = canEdit && ["REQUESTED", "CONFIRMED", "SCHEDULED"].includes(job.status);
  const { setNodeRef, listeners, attributes, transform, isDragging } = useDraggable({
    id: `chip:${job.id}:${from}`,
    data: { jobId: job.id, from, start: job.start },
    disabled: !movable,
  });
  const draft = Boolean(job.draft) || job.draftTime;
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      style={{
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
      }}
      className={cn(
        "block w-full truncate rounded-md border px-1.5 py-1 text-left text-[11px] leading-tight",
        draft ? DRAFT_BLOCK : (STATUS_BLOCK[job.status] ?? STATUS_BLOCK.CONFIRMED),
        isDragging && "z-30 shadow-raised",
      )}
      aria-label={`J-${job.number} ${job.client} ${timeRange(job.start, job.minutes)}`}
    >
      <span className="font-semibold">{timeRange(job.start, job.minutes).split("–")[0]}</span>{" "}
      {job.client}
    </button>
  );
}

function Cell({ id, children, off }: { id: string; children: React.ReactNode; off?: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex min-h-16 flex-col gap-1 border-b border-l border-line p-1",
        off &&
          "bg-[repeating-linear-gradient(135deg,var(--coral-tint)_0_6px,transparent_6px_12px)]",
        isOver && "bg-green-tint",
      )}
    >
      {children}
    </div>
  );
}

/** Week grid: rows = cleaners, columns = Mon–Sun. Drag a job to another cleaner and/or day (time of day kept). */
export function WeekBoardView({ week, canEdit }: { week: Week; canEdit: boolean }) {
  const { run, pending, clearPending } = useDispatch();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over) return;
    const [, staffId, day] = String(e.over.id).split("|") as [string, string, string];
    const d = e.active.data.current as { jobId: string; from: string; start: string };
    const fromStaff = d.from === "unassigned" ? null : d.from;
    const sameDay =
      d.start &&
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(
        new Date(d.start),
      ) === day;
    if (sameDay && staffId === fromStaff) return;
    if (staffId === "unassigned") return;
    if (sameDay && !fromStaff)
      return run("Assign", (reason) => assignAction(d.jobId, staffId, reason), "Assigned (draft)");
    run(
      "Move job",
      (reason) =>
        moveAction(d.jobId, {
          start: isoAt(day, minuteOfDay(d.start)),
          fromStaffId: fromStaff,
          toStaffId: staffId,
          overrideReason: reason,
        }),
      "Moved (draft)",
    );
  };
  return (
    <DndContext
      sensors={sensors}
      onDragEnd={onDragEnd}
      accessibility={{
        announcements: boardAnnouncements(
          jobLabelFrom([...week.rows.flatMap((r) => r.cells.flat()), ...week.unassigned.flat()]),
          (id) => {
            const [, who, day] = String(id).split("|");
            const name =
              who === "unassigned"
                ? "unassigned"
                : (week.rows.find((r) => r.staffId === who)?.name ?? "a cleaner");
            const when = day
              ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-CA", {
                  weekday: "long",
                  month: "short",
                  day: "numeric",
                  timeZone: "UTC",
                })
              : "";
            return `${name}, ${when}`;
          },
        ),
        screenReaderInstructions: {
          draggable:
            "Press space to pick up a job, use the arrow keys to move it to another cleaner or day, and space again to drop.",
        },
      }}
    >
      <div className="overflow-x-auto rounded-card-admin border border-line bg-surface">
        <div className="grid min-w-[1100px] grid-cols-[180px_repeat(7,minmax(0,1fr))]">
          <span className="border-b border-line px-3 py-2 text-xs font-semibold tracking-[0.06em] text-ink-muted uppercase">
            Cleaner
          </span>
          {week.days.map((d) => (
            <Link
              key={d}
              href={`/admin/schedule?date=${d}`}
              className="border-b border-l border-line px-2 py-2 text-xs font-semibold text-ink-2 hover:underline"
            >
              {dayLabel(d)}
            </Link>
          ))}
          <div className="border-b border-line bg-coral-tint/40 px-3 py-2 text-sm font-semibold text-coral">
            Unassigned
          </div>
          {week.days.map((d, i) => (
            <Cell key={d} id={`cell|unassigned|${d}`}>
              {week.unassigned[i]!.map((j) => (
                <WeekChip key={j.id} job={j} from="unassigned" canEdit={canEdit} />
              ))}
            </Cell>
          ))}
          {week.rows.map((r) => (
            <React.Fragment key={r.staffId}>
              <div className="flex flex-col justify-center border-b border-line px-3 py-1">
                <span className="truncate text-sm font-semibold text-ink">{r.name}</span>
                <span
                  className={cn(
                    "text-xs",
                    r.weekMinutes > r.maxMinutes ? "font-semibold text-coral" : "text-ink-muted",
                  )}
                >
                  {Math.round((r.weekMinutes / 60) * 10) / 10} / {r.maxMinutes / 60} h
                </span>
              </div>
              {week.days.map((d, i) => (
                <Cell key={d} id={`cell|${r.staffId}|${d}`} off={r.timeOffDays.includes(d)}>
                  {r.cells[i]!.map((j) => (
                    <WeekChip key={j.id} job={j} from={r.staffId} canEdit={canEdit} />
                  ))}
                </Cell>
              ))}
            </React.Fragment>
          ))}
        </div>
      </div>
      <ConflictDialog pending={pending} onClose={clearPending} />
    </DndContext>
  );
}

export function MonthView({ month }: { month: Month }) {
  return (
    <div className="overflow-x-auto rounded-card-admin border border-line bg-surface">
      <div className="grid min-w-[720px] grid-cols-7">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <span
            key={d}
            className="border-b border-line px-2 py-2 text-xs font-semibold tracking-[0.06em] text-ink-muted uppercase"
          >
            {d}
          </span>
        ))}
        {month.days.map((d) => (
          <Link
            key={d.ymd}
            href={`/admin/schedule?date=${d.ymd}`}
            className={cn(
              "flex min-h-24 flex-col gap-1 border-b border-l border-line p-2 text-sm hover:bg-admin-ground focus-visible:outline-2 focus-visible:outline-green",
              !d.inMonth && "bg-admin-ground/60 text-ink-muted",
            )}
            aria-label={`${d.ymd}: ${d.total} jobs, ${d.unassigned} unassigned`}
          >
            <span className="font-semibold">{Number(d.ymd.slice(8))}</span>
            {d.total > 0 && (
              <span className="text-ink-2">
                {d.total} job{d.total === 1 ? "" : "s"}
              </span>
            )}
            {d.unassigned > 0 && (
              <span className="text-xs font-semibold text-coral">{d.unassigned} unassigned</span>
            )}
            {d.drafts > 0 && (
              <span className="text-xs font-semibold text-sun-ink">{d.drafts} draft</span>
            )}
          </Link>
        ))}
      </div>
    </div>
  );
}
