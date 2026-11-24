"use client";

import * as React from "react";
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
import { GripVertical, Megaphone, Users } from "lucide-react";

import { cn } from "@/lib/utils";
import type { DayBoard } from "@/server/services/schedule-board";
import {
  assignAction,
  decideClaimAction,
  moveAction,
  postOpenShiftAction,
  unassignAction,
} from "@/server/actions/schedule";

import {
  clock,
  END_MIN,
  isoAt,
  minuteOfDay,
  pctOf,
  snap,
  SPAN,
  START_MIN,
  timeRange,
} from "./board-utils";
import { boardAnnouncements, jobLabelFrom } from "./announcements";
import { ConflictDialog } from "./conflict-dialog";
import { JobBlock } from "./job-block";
import { JobPanel } from "./job-panel";
import { useDispatch } from "./use-dispatch";

type Row = DayBoard["rows"][number];
type QueueJob = DayBoard["unassigned"][number];
const HOURS = Array.from({ length: (END_MIN - START_MIN) / 60 + 1 }, (_, i) => START_MIN + i * 60);

function Lane({
  id,
  children,
  className,
  label,
}: {
  id: string;
  children: React.ReactNode;
  className?: string;
  label: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      data-lane={id}
      aria-label={label}
      className={cn("relative h-16 border-b border-line", isOver && "bg-green-tint", className)}
    >
      {HOURS.slice(1, -1).map((h) => (
        <span
          key={h}
          aria-hidden
          className="absolute inset-y-0 border-l border-line/70"
          style={{ left: `${pctOf(h)}%` }}
        />
      ))}
      {children}
    </div>
  );
}

function QueueCard({
  job,
  onOpen,
  canEdit,
}: {
  job: QueueJob;
  onOpen: () => void;
  canEdit: boolean;
}) {
  const { setNodeRef, listeners, attributes, isDragging, transform } = useDraggable({
    id: `queue:${job.id}`,
    data: { jobId: job.id },
    disabled: !canEdit,
  });
  return (
    <li
      ref={setNodeRef}
      style={{
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
      }}
      className={cn(
        "relative rounded-xl border border-line bg-surface p-2.5 shadow-card",
        isDragging && "z-40 shadow-raised",
      )}
      data-queue-job={job.id}
    >
      <div className="flex items-start gap-1.5">
        {canEdit && (
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Drag J-${job.number} onto a cleaner`}
            className="grid size-8 shrink-0 cursor-grab place-items-center rounded-md text-ink-muted hover:bg-neutral-tint focus-visible:outline-2 focus-visible:outline-green"
          >
            <GripVertical aria-hidden className="size-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-green"
        >
          <span className="block truncate text-sm font-semibold text-ink">{job.client}</span>
          <span className="block text-xs text-ink-muted">
            J-{job.number} · {timeRange(job.start, job.minutes)} · needs {job.needed}
          </span>
          {job.suggestions[0] && (
            <span className="mt-1 block truncate text-xs text-green-dark">
              Suggested: {job.suggestions.map((s) => s.name).join(", ")}
            </span>
          )}
        </button>
      </div>
    </li>
  );
}

/** Day timeline: rows = cleaners (grouped by team) + Open shifts; columns = 7 am–7 pm. */
export function DayBoardView({ board, canEdit }: { board: DayBoard; canEdit: boolean }) {
  const { run, pending, clearPending } = useDispatch();
  const [open, setOpen] = React.useState<{
    job: DayBoard["rows"][number]["jobs"][number];
    suggestions?: QueueJob["suggestions"];
  } | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] },
    }),
  );
  const staff = board.rows.map((r) => ({ staffId: r.staffId, name: r.name }));
  const nameOf = (id: string) => staff.find((s) => s.staffId === id)?.name ?? "cleaner";

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over) return;
    const target = String(e.over.id);
    const data = e.active.data.current as { jobId: string; rowId?: string; minutes?: number };
    const fromRow =
      data.rowId && data.rowId !== "open" && data.rowId !== "queue" ? data.rowId : null;
    if (target === "queue") {
      if (fromRow)
        run(
          `Unassign ${nameOf(fromRow)}`,
          () => unassignAction(data.jobId, fromRow),
          "Unassigned (draft)",
        );
      return;
    }
    if (target === "row:open") {
      run("Post open shift", () => postOpenShiftAction(data.jobId), "Posted as an open shift");
      return;
    }
    const toStaff = target.replace(/^row:/, "");
    if (String(e.active.id).startsWith("queue:")) {
      run(
        `Assign ${nameOf(toStaff)}`,
        (reason) => assignAction(data.jobId, toStaff, reason),
        `${nameOf(toStaff)} assigned (draft)`,
      );
      return;
    }
    // Timeline block: new start from where its left edge landed in the lane.
    const lane = e.over.rect;
    const left = e.active.rect.current.translated?.left ?? 0;
    const minute = snap(START_MIN + ((left - lane.left) / lane.width) * SPAN);
    const job = board.rows.flatMap((r) => r.jobs).find((j) => j.id === data.jobId);
    const sameTime = job && Math.abs(minute - minuteOfDay(job.start)) < 15;
    if (sameTime && toStaff === fromRow) return;
    run(
      toStaff === fromRow ? "Move job" : `Move to ${nameOf(toStaff)}`,
      (reason) =>
        moveAction(data.jobId, {
          start: isoAt(board.ymd, sameTime && job ? minuteOfDay(job.start) : minute),
          fromStaffId: fromRow,
          toStaffId: toStaff,
          overrideReason: reason,
        }),
      toStaff === fromRow
        ? `Moved to ${clock(minute)} (draft)`
        : `Moved to ${nameOf(toStaff)} (draft)`,
    );
  };

  let lastTeam: string | null | undefined;
  return (
    <DndContext
      sensors={sensors}
      onDragEnd={onDragEnd}
      accessibility={{
        announcements: boardAnnouncements(
          jobLabelFrom([
            ...board.rows.flatMap((r) => r.jobs),
            ...board.openShifts,
            ...board.unassigned,
          ]),
          (id) => {
            const target = String(id);
            if (target === "queue") return "the unassigned queue";
            if (target === "row:open") return "open shifts";
            return `${nameOf(target.replace(/^row:/, ""))}'s row`;
          },
        ),
        screenReaderInstructions: {
          draggable:
            "Press space to pick up a job, use the arrow keys to move it, and space again to drop. Press enter on a job to open its panel instead.",
        },
      }}
    >
      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <QueuePanel
          board={board}
          canEdit={canEdit}
          onOpen={(j) => setOpen({ job: j, suggestions: j.suggestions })}
        />
        <section
          aria-label="Timeline"
          className="overflow-x-auto rounded-card-admin border border-line bg-surface"
        >
          <div className="min-w-[960px]">
            <div className="sticky top-0 z-20 grid grid-cols-[200px_minmax(0,1fr)] border-b border-line bg-surface">
              <span className="px-3 py-2 text-xs font-semibold tracking-[0.06em] text-ink-muted uppercase">
                Team
              </span>
              <div className="relative h-8">
                {HOURS.map((h) => (
                  <span
                    key={h}
                    className="absolute top-2 -translate-x-1/2 text-xs text-ink-muted first:translate-x-0 last:-translate-x-full"
                    style={{ left: `${pctOf(h)}%` }}
                  >
                    {clock(h)}
                  </span>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-[200px_minmax(0,1fr)]">
              <div className="flex h-16 items-center gap-2 border-b border-line bg-sun-tint/40 px-3 text-sm font-semibold text-ink">
                <Megaphone aria-hidden className="size-4" /> Open shifts
              </div>
              <Lane id="row:open" label="Open shifts" className="bg-sun-tint/20">
                {board.openShifts.map((j) => (
                  <div
                    key={j.id}
                    className="absolute top-1.5 bottom-1.5 z-10 overflow-hidden rounded-lg border border-dashed border-sun-ink bg-sun-tint px-2 text-xs"
                    style={{
                      left: `${pctOf(minuteOfDay(j.start))}%`,
                      width: `${Math.max(1.5, pctOf(minuteOfDay(j.start) + j.minutes) - pctOf(minuteOfDay(j.start)))}%`,
                    }}
                  >
                    <span className="block truncate font-semibold">{j.client}</span>
                    <span className="block truncate">
                      {j.claims.length
                        ? `${j.claims.length} claim${j.claims.length === 1 ? "" : "s"}: `
                        : "Unclaimed"}
                      {j.claims.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className="ml-1 underline"
                          onClick={() =>
                            run(
                              `Approve ${c.name}`,
                              () => decideClaimAction(c.id, true),
                              `${c.name} approved`,
                            )
                          }
                        >
                          approve {c.name}
                        </button>
                      ))}
                    </span>
                  </div>
                ))}
              </Lane>
              {board.rows.map((r: Row) => {
                const header =
                  r.team?.name !== lastTeam ? ((lastTeam = r.team?.name ?? null), true) : false;
                return (
                  <React.Fragment key={r.staffId}>
                    {header && (
                      <div className="col-span-2 flex items-center gap-2 border-b border-line bg-admin-ground px-3 py-1 text-xs font-semibold tracking-[0.06em] text-ink-muted uppercase">
                        <Users aria-hidden className="size-3.5" />
                        {r.team?.name ?? "No team"}
                      </div>
                    )}
                    <div
                      className="flex h-16 flex-col justify-center border-b border-line px-3"
                      data-staff-row={r.staffId}
                    >
                      <span className="truncate text-sm font-semibold text-ink">
                        {r.name}
                        {r.isLead ? " · lead" : ""}
                      </span>
                      <span
                        className={cn(
                          "text-xs",
                          r.minutes > 480 ? "font-semibold text-coral" : "text-ink-muted",
                        )}
                      >
                        {Math.round((r.minutes / 60) * 10) / 10} h
                        {r.timeOff.some((t) => t.approved) ? " · time off" : ""}
                      </span>
                    </div>
                    <Lane id={`row:${r.staffId}`} label={`${r.name}'s day`}>
                      <Unavailable availability={r.availability} />
                      {r.timeOff.map((t, i) => (
                        <span
                          key={i}
                          aria-label={`${t.approved ? "Time off" : "Time off requested"} ${clock(Math.max(t.start, START_MIN))}–${clock(Math.min(t.end, END_MIN))}`}
                          role="img"
                          className={cn(
                            "absolute inset-y-0 z-0",
                            t.approved
                              ? "bg-[repeating-linear-gradient(135deg,var(--coral-tint)_0_6px,transparent_6px_12px)]"
                              : "bg-[repeating-linear-gradient(135deg,var(--sun-tint)_0_6px,transparent_6px_12px)]",
                          )}
                          style={{
                            left: `${pctOf(t.start)}%`,
                            width: `${pctOf(t.end) - pctOf(t.start)}%`,
                          }}
                          data-time-off
                        />
                      ))}
                      {r.jobs.map((j) => (
                        <JobBlock
                          key={j.id}
                          job={j}
                          rowId={r.staffId}
                          canEdit={canEdit}
                          onOpen={() => setOpen({ job: j })}
                          onResize={(minutes) =>
                            run(
                              "Change duration",
                              (reason) =>
                                moveAction(j.id, {
                                  start: j.start,
                                  minutes,
                                  overrideReason: reason,
                                }),
                              `Duration ${minutes} min (draft)`,
                            )
                          }
                        />
                      ))}
                    </Lane>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </section>
      </div>
      <JobPanel
        job={open?.job ?? null}
        suggestions={open?.suggestions}
        ymd={board.ymd}
        staff={staff}
        canEdit={canEdit}
        run={run}
        onClose={() => setOpen(null)}
      />
      <ConflictDialog pending={pending} onClose={clearPending} />
    </DndContext>
  );
}

/** Shade the parts of the board outside the cleaner's availability. */
function Unavailable({ availability }: { availability: { start: number; end: number }[] }) {
  const free = [...availability].sort((a, b) => a.start - b.start);
  const gaps: [number, number][] = [];
  let cursor = START_MIN;
  for (const a of free) {
    if (a.start > cursor) gaps.push([cursor, a.start]);
    cursor = Math.max(cursor, a.end);
  }
  if (cursor < END_MIN) gaps.push([cursor, END_MIN]);
  return (
    <>
      {gaps.map(([s, e]) => (
        <span
          key={s}
          aria-hidden
          className="absolute inset-y-0 z-0 bg-neutral-tint/70"
          style={{ left: `${pctOf(s)}%`, width: `${pctOf(e) - pctOf(s)}%` }}
        />
      ))}
    </>
  );
}

function QueuePanel({
  board,
  canEdit,
  onOpen,
}: {
  board: DayBoard;
  canEdit: boolean;
  onOpen: (j: QueueJob) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: "queue" });
  return (
    <section
      ref={setNodeRef}
      aria-labelledby="queue-h"
      className={cn(
        "flex max-h-[75dvh] flex-col gap-2 overflow-y-auto rounded-card-admin border border-line bg-surface p-3",
        isOver && "bg-green-tint",
      )}
    >
      <h2 id="queue-h" className="font-display text-base font-bold text-ink">
        Unassigned{" "}
        <span className="rounded-pill bg-coral-tint px-2 text-sm text-coral">
          {board.unassigned.length}
        </span>
      </h2>
      <p className="text-xs text-ink-muted">
        Drag onto a cleaner, or open a job to assign. Drop a job here to unassign.
      </p>
      <ul className="flex flex-col gap-2">
        {board.unassigned.map((j) => (
          <QueueCard key={j.id} job={j} canEdit={canEdit} onOpen={() => onOpen(j)} />
        ))}
        {!board.unassigned.length && (
          <li className="py-6 text-center text-sm text-ink-muted">Everything is assigned.</li>
        )}
      </ul>
    </section>
  );
}
