"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { formatCents } from "@/lib/money";
import type { BoardColumn, LeadCard } from "@/server/services/crm/leads";
import { moveLeadAction } from "@/server/actions/crm";

import { LeadCardView } from "./lead-card";
import { LostReasonDialog } from "./lost-reason-dialog";

type Col = Omit<BoardColumn, "cards" | "count" | "valueCents"> & { cards: LeadCard[] };

/** Arrow keys jump between columns (instead of nudging by pixels). */
const columnKeys: KeyboardCoordinateGetter = (event, { context }) => {
  const { active, collisionRect } = context;
  if (!active || !collisionRect || !["ArrowRight", "ArrowLeft"].includes(event.code))
    return undefined;
  event.preventDefault();
  // Read column boxes from the DOM: dnd-kit measures droppables asynchronously after pick-up.
  const cols = [...document.querySelectorAll<HTMLElement>("[data-column]")]
    .map((el) => el.getBoundingClientRect())
    .sort((a, b) => a.left - b.left);
  const x = collisionRect.left + collisionRect.width / 2;
  const target =
    event.code === "ArrowRight"
      ? cols.find((r) => r.left > x)
      : [...cols].reverse().find((r) => r.left + r.width < x);
  if (!target) return undefined;
  return { x: target.left + target.width / 2 - collisionRect.width / 2, y: target.top + 56 };
};

export function KanbanBoard({
  columns,
  pipeline,
  baseQuery,
  canEdit,
}: {
  columns: BoardColumn[];
  pipeline: string;
  baseQuery: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const hrefFor = (id: string) => `/admin/leads?${baseQuery ? `${baseQuery}&` : ""}lead=${id}`;
  const [cols, setCols] = React.useState<Col[]>(() =>
    columns.map(({ cards, status, label }) => ({ status, label, cards })),
  );
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [pendingLost, setPendingLost] = React.useState<{ lead: LeadCard; from: string } | null>(
    null,
  );
  React.useEffect(
    () => setCols(columns.map(({ cards, status, label }) => ({ status, label, cards }))),
    [columns],
  );
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: columnKeys }),
  );
  const label = (s: string) => cols.find((c) => c.status === s)?.label ?? s;
  const find = (id: string) =>
    cols
      .flatMap((c) => c.cards.map((card) => ({ card, from: c.status })))
      .find((x) => x.card.id === id);

  const relocate = (id: string, to: string) =>
    setCols((cs) => {
      const card = cs.flatMap((c) => c.cards).find((c) => c.id === id);
      if (!card) return cs;
      return cs.map((c) =>
        c.status === to
          ? {
              ...c,
              cards: [
                { ...card, status: to as LeadCard["status"] },
                ...c.cards.filter((x) => x.id !== id),
              ],
            }
          : { ...c, cards: c.cards.filter((x) => x.id !== id) },
      );
    });

  async function move(lead: LeadCard, from: string, to: string, reason?: string) {
    relocate(lead.id, to);
    // A thrown action (network/server error) must roll the card back too.
    const r = await moveLeadAction(lead.id, to, reason ?? null).catch(() => ({
      ok: false as const,
      error: "Couldn't move the lead. Try again.",
    }));
    if (!r.ok) {
      relocate(lead.id, from);
      toast.error("error" in r ? r.error : "Couldn't move the lead.");
      return;
    }
    toast.success(`${lead.name} moved to ${label(to)}`);
    router.refresh();
  }

  function request(id: string, to: string) {
    const hit = find(id);
    if (!hit || hit.from === to) return;
    if (hit.card.converted)
      return void toast.error("This lead is already a client and stays in Won.");
    if (to === "LOST") return setPendingLost({ lead: hit.card, from: hit.from });
    void move(hit.card, hit.from, to);
  }

  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    if (e.over) request(String(e.active.id), String(e.over.id));
  };
  const active = activeId ? find(activeId)?.card : null;

  return (
    <>
      <DndContext
        sensors={sensors}
        onDragStart={(e) => setActiveId(String(e.active.id))}
        onDragCancel={() => setActiveId(null)}
        onDragEnd={onDragEnd}
        accessibility={{
          screenReaderInstructions: {
            draggable:
              "To move a lead, press space or enter to pick it up, use the left and right arrow keys to choose a stage, then press space or enter to drop it. Press escape to cancel.",
          },
          announcements: {
            onDragStart: ({ active: a }) => `Picked up ${find(String(a.id))?.card.name ?? "lead"}.`,
            onDragOver: ({ over }) =>
              over ? `Over ${label(String(over.id))}.` : "Not over a stage.",
            onDragEnd: ({ active: a, over }) =>
              over
                ? `Dropped ${find(String(a.id))?.card.name ?? "lead"} in ${label(String(over.id))}.`
                : "Dropped. The lead was not moved.",
            onDragCancel: () => "Move cancelled.",
          },
        }}
      >
        <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-0 sm:px-0" data-pipeline={pipeline}>
          <div className="grid min-w-[1180px] grid-cols-6 gap-3">
            {cols.map((c) => (
              <Column
                key={c.status}
                col={c}
                canEdit={canEdit}
                hrefFor={hrefFor}
                onMove={request}
                labels={cols.map((x) => [x.status, x.label] as const)}
              />
            ))}
          </div>
        </div>
        <DragOverlay dropAnimation={null}>
          {active ? <LeadCardView lead={active} href={hrefFor(active.id)} dragging /> : null}
        </DragOverlay>
      </DndContext>
      <LostReasonDialog
        lead={pendingLost?.lead ?? null}
        onCancel={() => setPendingLost(null)}
        onConfirm={(reason) => {
          const p = pendingLost!;
          setPendingLost(null);
          void move(p.lead, p.from, "LOST", reason);
        }}
      />
    </>
  );
}

function Column({
  col,
  canEdit,
  hrefFor,
  onMove,
  labels,
}: {
  col: Col;
  canEdit: boolean;
  hrefFor: (id: string) => string;
  onMove: (id: string, to: string) => void;
  labels: (readonly [string, string])[];
}) {
  const { setNodeRef, isOver } = useDroppable({ id: col.status, disabled: !canEdit });
  const value = col.cards.reduce((s, c) => s + c.valueCents, 0);
  const headingId = `col-${col.status}`;
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      data-column={col.status}
      className={cn(
        "flex min-h-[420px] flex-col gap-2 rounded-card-admin bg-admin-ground p-2.5 transition-colors",
        isOver && "bg-green-tint outline-2 outline-green outline-dashed",
      )}
    >
      <header className="flex items-baseline justify-between gap-2 px-1 pt-1">
        <h2 id={headingId} className="font-display text-[15px] font-bold text-ink">
          {col.label}{" "}
          <span
            className="ml-1 rounded-pill bg-surface px-2 py-0.5 text-xs font-semibold text-ink-2"
            data-count
          >
            {col.cards.length}
          </span>
        </h2>
        <span className="text-xs font-semibold text-ink-2 tabular-nums" data-value>
          {formatCents(value)}
        </span>
      </header>
      <ul className="flex flex-col gap-2">
        {col.cards.map((card) => (
          <li key={card.id}>
            <DraggableCard
              card={card}
              href={hrefFor(card.id)}
              canEdit={canEdit && !card.converted}
              onMove={onMove}
              labels={labels}
            />
          </li>
        ))}
        {col.cards.length === 0 && (
          <li className="rounded-xl border border-dashed border-line-strong px-3 py-6 text-center text-sm text-ink-muted">
            No leads
          </li>
        )}
      </ul>
    </section>
  );
}

function DraggableCard({
  card,
  href,
  canEdit,
  onMove,
  labels,
}: {
  card: LeadCard;
  href: string;
  canEdit: boolean;
  onMove: (id: string, to: string) => void;
  labels: (readonly [string, string])[];
}) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: card.id,
    disabled: !canEdit,
  });
  return (
    <div
      ref={setNodeRef}
      onPointerDown={
        listeners?.onPointerDown as React.PointerEventHandler<HTMLDivElement> | undefined
      }
      className={cn(
        "group relative",
        isDragging && "opacity-40",
        canEdit && "cursor-grab active:cursor-grabbing",
      )}
    >
      <LeadCardView lead={card} href={href} className="pr-9" />
      {canEdit && (
        <div className="absolute top-1.5 right-1 flex flex-col items-center">
          <button
            type="button"
            {...attributes}
            onKeyDown={
              listeners?.onKeyDown as React.KeyboardEventHandler<HTMLButtonElement> | undefined
            }
            aria-label={`Drag ${card.name}`}
            aria-roledescription="draggable lead"
            className="grid size-8 place-items-center rounded-md text-ink-muted hover:bg-neutral-tint hover:text-ink focus-visible:outline-2 focus-visible:outline-green"
          >
            <GripVertical aria-hidden className="size-4" />
          </button>
          <label className="sr-only" htmlFor={`move-${card.id}`}>
            Move {card.name} to stage
          </label>
          <select
            id={`move-${card.id}`}
            value={card.status}
            onChange={(e) => onMove(card.id, e.target.value)}
            className="sr-only focus:not-sr-only focus:absolute focus:top-9 focus:right-0 focus:z-10 focus:rounded-md focus:border focus:border-line-strong focus:bg-surface focus:p-1 focus:text-sm"
          >
            {labels.map(([s, l]) => (
              <option key={s} value={s}>
                {l}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
