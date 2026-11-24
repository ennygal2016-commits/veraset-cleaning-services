"use client";

import * as React from "react";
import { Camera, Check } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import type { AppJob } from "@/lib/staff-offline/apply";
import { reassignTaskAction } from "@/server/actions/staff-app";

import { useStaffApp } from "./provider";

type Props = {
  job: AppJob;
  meStaffId: string;
  enabled: boolean;
  onPhoto: (taskId: string) => void;
};

/** Room tabs with counts; tap a task to tick/untick; camera badge for photo-required tasks. */
export function JobChecklist({ job, meStaffId, enabled, onPhoto }: Props) {
  const { enqueue, refresh } = useStaffApp();
  const rooms = job.rooms;
  const [room, setRoom] = React.useState(rooms[0]?.room ?? "");
  const [mine, setMine] = React.useState(false);
  const me = job.crew.find((c) => c.staffId === meStaffId);
  const isLead = Boolean(me?.lead);
  const tabRefs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const active = rooms.some((r) => r.room === room) ? room : (rooms[0]?.room ?? "");
  const tasks = job.tasks.filter(
    (t) => t.room === active && (!mine || !t.assignedStaffId || t.assignedStaffId === meStaffId),
  );
  const nameOf = (id: string | null) => job.crew.find((c) => c.staffId === id)?.name;

  if (!rooms.length)
    return (
      <p className="rounded-card border border-line bg-surface p-4 text-ink-2">
        No checklist for this visit.
      </p>
    );

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + rooms.length) % rooms.length;
    setRoom(rooms[n]!.room);
    tabRefs.current[n]?.focus();
  };

  return (
    <section aria-labelledby="checklist-h" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 id="checklist-h" className="font-display text-lg font-bold text-ink">
          Checklist
        </h3>
        {job.crew.length > 1 && (
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-2">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={mine}
              onChange={(e) => setMine(e.target.checked)}
            />{" "}
            My tasks
          </label>
        )}
      </div>
      <div role="tablist" aria-label="Rooms" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {rooms.map((r, i) => {
          const sel = r.room === active;
          return (
            <button
              key={r.room}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              role="tab"
              type="button"
              id={`tab-${i}`}
              aria-selected={sel}
              aria-controls="room-panel"
              tabIndex={sel ? 0 : -1}
              onKeyDown={(e) => onKey(e, i)}
              onClick={() => setRoom(r.room)}
              className={cn(
                "flex min-h-11 shrink-0 items-center gap-2 rounded-pill border px-4 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
                sel ? "border-ink bg-ink text-on-ink" : "border-line-strong bg-surface text-ink",
              )}
            >
              {r.room}
              <span
                className={cn(
                  "rounded-pill px-1.5 text-xs tabular-nums",
                  r.done === r.total ? "bg-green text-on-ink" : sel ? "bg-ink-hover" : "bg-ground",
                )}
              >
                {r.done}/{r.total}
              </span>
            </button>
          );
        })}
      </div>
      {!enabled && (
        <p className="rounded-xl bg-blue-tint p-3 text-sm font-semibold text-blue">
          Check in to start ticking tasks.
        </p>
      )}
      <div
        id="room-panel"
        role="tabpanel"
        aria-labelledby={`tab-${rooms.findIndex((r) => r.room === active)}`}
      >
        <ul className="flex flex-col gap-2">
          {tasks.map((t) => {
            const done = t.status !== "PENDING";
            const needsPhoto = t.requiresPhoto && done && !t.photos;
            const assignee = nameOf(t.assignedStaffId);
            return (
              <li
                key={t.id}
                className={cn(
                  "rounded-card border bg-surface",
                  done ? "border-green/40" : "border-line",
                  t.assignedStaffId === meStaffId && "ring-2 ring-sun",
                )}
              >
                <div className="flex items-stretch">
                  <button
                    type="button"
                    disabled={!enabled}
                    aria-pressed={done}
                    onClick={() =>
                      void enqueue("tick", job.id, {
                        taskId: t.id,
                        status: done ? "PENDING" : "DONE",
                      })
                    }
                    className="flex min-h-14 flex-1 items-center gap-3 p-3 text-left focus-visible:outline-2 focus-visible:outline-green disabled:opacity-60"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-lg border-2",
                        done ? "border-green bg-green text-on-ink" : "border-line-strong",
                      )}
                    >
                      {done && <Check className="size-4" strokeWidth={3} />}
                    </span>
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "block text-[15px] font-medium",
                          done ? "text-ink-2 line-through decoration-ink-muted" : "text-ink",
                        )}
                      >
                        {t.label}
                      </span>
                      {assignee && (
                        <span className="block text-xs font-semibold text-ink-muted">
                          Assigned to {t.assignedStaffId === meStaffId ? "you" : assignee}
                        </span>
                      )}
                    </span>
                  </button>
                  {t.requiresPhoto && (
                    <button
                      type="button"
                      disabled={!enabled}
                      onClick={() => onPhoto(t.id)}
                      aria-label={`Add photo for ${t.label}${t.photos ? ` (${t.photos} taken)` : " (required)"}`}
                      className={cn(
                        "m-2 flex min-w-14 flex-col items-center justify-center rounded-xl px-2 text-[11px] font-bold focus-visible:outline-2 focus-visible:outline-green disabled:opacity-60",
                        t.photos
                          ? "bg-green-tint text-green-dark"
                          : needsPhoto
                            ? "bg-coral-tint text-coral"
                            : "bg-sun-tint text-sun-ink",
                      )}
                    >
                      <Camera aria-hidden className="size-5" />
                      {t.photos ? (
                        <span className="flex items-center gap-0.5">
                          {t.photos}
                          <Check aria-hidden className="size-3" strokeWidth={3} />
                        </span>
                      ) : (
                        "Photo"
                      )}
                    </button>
                  )}
                </div>
                {isLead && job.crew.length > 1 && (
                  <label className="flex items-center gap-2 border-t border-line px-3 py-2 text-xs font-semibold text-ink-2">
                    Assign
                    <select
                      className="min-h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm"
                      value={t.assignedStaffId ?? ""}
                      onChange={async (e) => {
                        const r = await reassignTaskAction(job.id, t.id, e.target.value || null);
                        if (!r.ok) toast.error(r.error);
                        else {
                          toast.success("Task reassigned");
                          refresh();
                        }
                      }}
                    >
                      <option value="">Whole crew</option>
                      {job.crew.map((c) => (
                        <option key={c.staffId} value={c.staffId}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
