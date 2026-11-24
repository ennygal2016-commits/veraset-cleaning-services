/**
 * Screen-reader announcements for the dispatch boards' keyboard drag-and-drop. dnd-kit's defaults
 * read raw ids ("job:3f2a…:9c1d…"); these name the job and the cleaner/day instead.
 */
import type { Announcements } from "@dnd-kit/core";

type Id = string | number;

export function boardAnnouncements(
  describeJob: (id: Id) => string,
  describeTarget: (id: Id) => string,
): Announcements {
  return {
    onDragStart: ({ active }) =>
      `Picked up ${describeJob(active.id)}. Use the arrow keys to move it, space to drop, escape to cancel.`,
    onDragOver: ({ active, over }) =>
      over
        ? `${describeJob(active.id)} is over ${describeTarget(over.id)}.`
        : `${describeJob(active.id)} is not over a drop area.`,
    onDragEnd: ({ active, over }) =>
      over
        ? `Dropped ${describeJob(active.id)} on ${describeTarget(over.id)}.`
        : `${describeJob(active.id)} was dropped outside the board and stayed where it was.`,
    onDragCancel: ({ active }) => `Move cancelled. ${describeJob(active.id)} is back where it was.`,
  };
}

/** "J-1123 Liam Mensah" from a lookup of the board's jobs by id; falls back to "the job". */
export function jobLabelFrom(jobs: { id: string; number: number; client: string }[]) {
  const byId = new Map(jobs.map((j) => [j.id, `J-${j.number} ${j.client}`]));
  return (draggableId: Id) => {
    const jobId = String(draggableId).split(/[:|]/)[1] ?? "";
    return byId.get(jobId) ?? "the job";
  };
}
