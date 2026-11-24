"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, Megaphone, UserMinus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { BoardJob } from "@/server/services/schedule-board";
import {
  assignAction,
  moveAction,
  postOpenShiftAction,
  unassignAction,
} from "@/server/actions/schedule";

import { clock, isoAt, minuteOfDay, STATUS_LABEL, timeRange } from "./board-utils";

type Staff = { staffId: string; name: string };
type Run = (
  title: string,
  action: (reason: string | null) => Promise<{ ok: boolean; error?: string }>,
  success?: string,
) => void;
const sel =
  "min-h-11 w-full rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green";

/** Everything the drag-and-drop does, as a form (keyboard and screen-reader friendly). */
export function JobPanel({
  job,
  ymd,
  staff,
  canEdit,
  run,
  onClose,
  suggestions,
}: {
  job: BoardJob | null;
  ymd: string;
  staff: Staff[];
  canEdit: boolean;
  run: Run;
  onClose: () => void;
  suggestions?: { staffId: string; name: string; reasons: string[] }[];
}) {
  const [assignee, setAssignee] = React.useState("");
  const [time, setTime] = React.useState("");
  const [minutes, setMinutes] = React.useState(0);
  React.useEffect(() => {
    if (!job) return;
    const m = minuteOfDay(job.start);
    setTime(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
    setMinutes(job.minutes);
    setAssignee(suggestions?.[0]?.staffId ?? "");
  }, [job, suggestions]);
  if (!job) return null;
  const on = staff.filter((s) => job.staffIds.includes(s.staffId));
  const editable = canEdit && ["REQUESTED", "CONFIRMED", "SCHEDULED"].includes(job.status);
  const nameOf = (id: string) => staff.find((s) => s.staffId === id)?.name ?? "cleaner";
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto sm:max-w-md"
        // The board may re-render while the panel is open, replacing the block that opened it, so
        // return focus to the job's current block (or queue card) by id instead of the stale node.
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const target = document.querySelector<HTMLElement>(
            `[data-job="${job.id}"] button, [data-queue-job="${job.id}"] button`,
          );
          (target ?? document.querySelector<HTMLElement>("main"))?.focus();
        }}
      >
        <SheetHeader className="px-6 pt-6">
          <SheetTitle className="font-display text-xl font-bold">
            J-{job.number} · {job.client}
          </SheetTitle>
          <SheetDescription>
            {job.service} · {job.address} · {timeRange(job.start, job.minutes)} ·{" "}
            {STATUS_LABEL[job.status] ?? job.status}
            {job.draftTime ? " · time change not yet published" : ""}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-5 px-6 pb-8">
          {job.conflicts.length > 0 && (
            <ul
              className="flex flex-col gap-1.5 rounded-xl border border-coral bg-coral-tint p-3 text-sm text-coral"
              aria-label="Conflicts"
            >
              {job.conflicts.map((c, i) => (
                <li key={i}>{c.message}</li>
              ))}
              {job.overrideReason && (
                <li className="text-ink-2">Overridden: {job.overrideReason}</li>
              )}
            </ul>
          )}
          <section className="flex flex-col gap-2">
            <h3 className="font-semibold text-ink">
              Team ({on.length}/{job.teamSize})
            </h3>
            {on.map((s) => (
              <div key={s.staffId} className="flex items-center justify-between gap-2 text-[15px]">
                <span>{s.name}</span>
                {editable && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      run(
                        `Unassign ${s.name}`,
                        () => unassignAction(job.id, s.staffId),
                        `${s.name} removed (draft)`,
                      )
                    }
                  >
                    <UserMinus aria-hidden /> Unassign
                  </Button>
                )}
              </div>
            ))}
            {!on.length && <p className="text-sm text-ink-muted">No one assigned.</p>}
          </section>
          {editable && (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (assignee)
                  run(
                    `Assign ${nameOf(assignee)}`,
                    (reason) => assignAction(job.id, assignee, reason),
                    `${nameOf(assignee)} assigned (draft)`,
                  );
              }}
            >
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
                Assign a cleaner
                <select
                  className={sel}
                  value={assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                >
                  <option value="">Choose…</option>
                  {suggestions?.length ? (
                    <optgroup label="Suggested">
                      {suggestions.map((s) => (
                        <option key={`s-${s.staffId}`} value={s.staffId}>
                          {s.name} — {s.reasons.join(", ")}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  <optgroup label="Everyone">
                    {staff
                      .filter((s) => !job.staffIds.includes(s.staffId))
                      .map((s) => (
                        <option key={s.staffId} value={s.staffId}>
                          {s.name}
                        </option>
                      ))}
                  </optgroup>
                </select>
              </label>
              <Button type="submit" size="sm" className="self-start" disabled={!assignee}>
                Assign
              </Button>
            </form>
          )}
          {editable && (
            <form
              className="grid grid-cols-2 gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const [h, m] = time.split(":").map(Number) as [number, number];
                run(
                  "Move job",
                  (reason) =>
                    moveAction(job.id, {
                      start: isoAt(ymd, h * 60 + m),
                      minutes,
                      overrideReason: reason,
                    }),
                  "Time changed (draft)",
                );
              }}
            >
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
                Start
                <input
                  type="time"
                  step={900}
                  className={sel}
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
                Duration (min)
                <input
                  type="number"
                  min={30}
                  step={15}
                  className={sel}
                  value={minutes}
                  onChange={(e) => setMinutes(Number(e.target.value))}
                />
              </label>
              <p className="col-span-2 text-xs text-ink-muted">
                Ends {clock(Number(time.split(":")[0]) * 60 + Number(time.split(":")[1]) + minutes)}
                . Clients see a 2-hour arrival window.
              </p>
              <Button type="submit" size="sm" variant="secondary" className="self-start">
                Change time
              </Button>
            </form>
          )}
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            {editable && !job.openShift && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  run(
                    "Post open shift",
                    () => postOpenShiftAction(job.id),
                    "Posted as an open shift",
                  )
                }
              >
                <Megaphone aria-hidden /> Post as open shift
              </Button>
            )}
            <Button size="sm" variant="ghost" asChild>
              <Link href={`/admin/jobs/${job.id}`}>
                <ExternalLink aria-hidden /> Open job
              </Link>
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
