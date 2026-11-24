"use client";

import * as React from "react";
import { useDraggable } from "@dnd-kit/core";
import { AlertTriangle, Check, RefreshCw } from "lucide-react";

import { cn } from "@/lib/utils";
import type { BoardJob } from "@/server/services/schedule-board";

import {
  DRAFT_BLOCK,
  minuteOfDay,
  pctOf,
  SNAP,
  SPAN,
  STATUS_BLOCK,
  STATUS_LABEL,
  timeRange,
} from "./board-utils";

/**
 * A job on a timeline row. Drag to move (row and time); drag the right edge to change duration;
 * click (or Enter) opens the job panel — the keyboard-friendly way to do everything.
 */
export function JobBlock({
  job,
  rowId,
  canEdit,
  onOpen,
  onResize,
}: {
  job: BoardJob;
  rowId: string;
  canEdit: boolean;
  onOpen: () => void;
  onResize: (minutes: number) => void;
}) {
  const movable =
    canEdit &&
    ["REQUESTED", "CONFIRMED", "SCHEDULED"].includes(job.status) &&
    job.draft !== "REMOVE";
  const { setNodeRef, listeners, attributes, isDragging, transform } = useDraggable({
    id: `job:${job.id}:${rowId}`,
    data: { jobId: job.id, rowId, minutes: job.minutes },
    disabled: !movable,
  });
  const [resizeDelta, setResizeDelta] = React.useState(0);
  const start = minuteOfDay(job.start);
  const minutes = job.minutes + resizeDelta;
  const left = pctOf(start);
  const width = Math.max(1.5, pctOf(start + minutes) - left);
  const draft = Boolean(job.draft) || job.draftTime;
  const label = `J-${job.number} ${job.client}, ${timeRange(job.start, minutes)}, ${STATUS_LABEL[job.status] ?? job.status}${draft ? ", draft" : ""}${job.conflicts.length ? `, ${job.conflicts.length} conflict${job.conflicts.length === 1 ? "" : "s"}` : ""}`;

  const startResize = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const lane = (e.currentTarget as HTMLElement).closest("[data-lane]") as HTMLElement | null;
    if (!lane) return;
    const pxPerMin = lane.getBoundingClientRect().width / SPAN;
    const x0 = e.clientX;
    let delta = 0;
    const move = (ev: PointerEvent) => {
      delta = Math.max(30 - job.minutes, Math.round((ev.clientX - x0) / pxPerMin / SNAP) * SNAP);
      setResizeDelta(delta);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setResizeDelta(0);
      if (delta) onResize(job.minutes + delta);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div
      ref={setNodeRef}
      data-job={job.id}
      data-draft={draft ? "true" : undefined}
      style={{
        left: `${left}%`,
        width: `${width}%`,
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
      }}
      className={cn(
        "absolute top-1.5 bottom-1.5 z-10 flex overflow-hidden rounded-lg border text-xs shadow-card",
        draft ? DRAFT_BLOCK : (STATUS_BLOCK[job.status] ?? STATUS_BLOCK.CONFIRMED),
        job.draft === "REMOVE" && "line-through opacity-50",
        job.conflicts.length && "ring-2 ring-coral",
        isDragging && "z-30 opacity-80 shadow-raised",
      )}
    >
      <button
        type="button"
        {...(movable ? attributes : {})}
        {...(movable ? listeners : {})}
        onClick={onOpen}
        aria-label={label}
        className={cn(
          "flex min-w-0 flex-1 flex-col items-start justify-center px-2 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink",
          movable && "cursor-grab active:cursor-grabbing",
        )}
      >
        <span className="flex w-full items-center gap-1 truncate font-semibold">
          {job.conflicts.length > 0 && (
            <AlertTriangle aria-hidden className="size-3.5 shrink-0 text-coral" />
          )}
          {job.isReclean && <RefreshCw aria-hidden className="size-3 shrink-0" />}
          <span className="truncate">{job.client}</span>
          {job.acknowledged && !draft && <Check aria-hidden className="ml-auto size-3 shrink-0" />}
        </span>
        <span className="truncate opacity-80">
          J-{job.number} · {timeRange(job.start, minutes)}
        </span>
      </button>
      {movable && (
        <span
          role="presentation"
          onPointerDown={startResize}
          className="w-2 shrink-0 cursor-ew-resize bg-black/10 hover:bg-black/25"
          title="Drag to change duration"
        />
      )}
    </div>
  );
}
