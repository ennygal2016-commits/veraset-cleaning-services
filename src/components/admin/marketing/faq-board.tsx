"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, Pencil, Star } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { deleteFaqAction, reorderFaqsAction, saveFaqAction } from "@/server/actions/marketing";

import { dangerBtn, inputClass, labelClass, primaryBtn, secondaryBtn, textareaClass } from "./ui";

export type FaqRow = {
  id: string;
  question: string;
  answer: string;
  category: string;
  serviceId: string | null;
  featured: boolean;
  published: boolean;
};

/** FAQs grouped by topic. Drag (pointer or keyboard: focus the grip, Space, arrows, Space) or use the arrow buttons. */
export function FaqBoard({
  faqs,
  services,
  editable,
}: {
  faqs: FaqRow[];
  services: { id: string; name: string }[];
  editable: boolean;
}) {
  const router = useRouter();
  const [groups, setGroups] = React.useState(() => group(faqs));
  const [editing, setEditing] = React.useState<FaqRow | "new" | null>(null);
  const [, start] = React.useTransition();
  React.useEffect(() => setGroups(group(faqs)), [faqs]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const persist = (category: string, rows: FaqRow[]) => {
    setGroups((g) => g.map((x) => (x.category === category ? { ...x, rows } : x)));
    start(async () => {
      const r = await reorderFaqsAction(
        category,
        rows.map((x) => x.id),
      );
      if (!r.ok) {
        toast.error(r.error);
        router.refresh();
      } else toast.success("Order saved");
    });
  };
  const onDrag = (category: string, rows: FaqRow[]) => (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    persist(
      category,
      arrayMove(
        rows,
        rows.findIndex((r) => r.id === e.active.id),
        rows.findIndex((r) => r.id === e.over!.id),
      ),
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {editable && (
        <button
          type="button"
          className={`${primaryBtn} self-start`}
          onClick={() => setEditing("new")}
        >
          New FAQ
        </button>
      )}
      {groups.map((g) => (
        <section
          key={g.category}
          aria-labelledby={`faq-${slug(g.category)}`}
          className="rounded-card-admin border border-line bg-surface"
        >
          <h2
            id={`faq-${slug(g.category)}`}
            className="border-b border-line px-5 py-3 font-display text-lg font-bold text-ink"
          >
            {g.category}{" "}
            <span className="text-sm font-medium text-ink-muted">· {g.rows.length}</span>
          </h2>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={onDrag(g.category, g.rows)}
          >
            <SortableContext items={g.rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
              <ol className="flex flex-col">
                {g.rows.map((row, i) => (
                  <SortableFaq
                    key={row.id}
                    row={row}
                    editable={editable}
                    first={i === 0}
                    last={i === g.rows.length - 1}
                    onMove={(d) => persist(g.category, arrayMove(g.rows, i, i + d))}
                    onEdit={() => setEditing(row)}
                  />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        </section>
      ))}
      {!groups.length && <p className="text-ink-2">No FAQs yet.</p>}
      {editing && (
        <FaqDialog
          row={editing === "new" ? null : editing}
          services={services}
          categories={groups.map((g) => g.category)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function SortableFaq({
  row,
  editable,
  first,
  last,
  onMove,
  onEdit,
}: {
  row: FaqRow;
  editable: boolean;
  first: boolean;
  last: boolean;
  onMove: (d: number) => void;
  onEdit: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: row.id,
    disabled: !editable,
  });
  const icon =
    "inline-flex size-11 items-center justify-center rounded-input text-ink-2 hover:bg-admin-ground hover:text-ink focus-visible:outline-2 focus-visible:outline-green disabled:opacity-40";
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-start gap-2 border-b border-line px-3 py-2 last:border-0",
        isDragging && "relative z-10 bg-green-tint",
      )}
      data-faq={row.question}
    >
      {editable && (
        <button
          type="button"
          className={cn(icon, "cursor-grab")}
          aria-label={`Drag ${row.question}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-5" aria-hidden />
        </button>
      )}
      <div className="min-w-0 flex-1 py-2.5">
        <p className="font-semibold text-ink">
          {row.question}
          {row.featured && (
            <Star
              aria-label="Featured on the home page"
              className="ml-2 inline size-4 fill-sun text-sun"
            />
          )}
          {!row.published && (
            <span className="ml-2 rounded-pill bg-sun-tint px-2 py-0.5 text-xs font-semibold text-sun-ink">
              Draft
            </span>
          )}
        </p>
        <p className="line-clamp-2 text-sm text-ink-2">{row.answer}</p>
      </div>
      {editable && (
        <div className="flex">
          <button
            type="button"
            className={icon}
            aria-label={`Move ${row.question} up`}
            disabled={first}
            onClick={() => onMove(-1)}
          >
            <ArrowUp className="size-5" aria-hidden />
          </button>
          <button
            type="button"
            className={icon}
            aria-label={`Move ${row.question} down`}
            disabled={last}
            onClick={() => onMove(1)}
          >
            <ArrowDown className="size-5" aria-hidden />
          </button>
          <button
            type="button"
            className={icon}
            aria-label={`Edit ${row.question}`}
            onClick={onEdit}
          >
            <Pencil className="size-5" aria-hidden />
          </button>
        </div>
      )}
    </li>
  );
}

function FaqDialog({
  row,
  services,
  categories,
  onClose,
}: {
  row: FaqRow | null;
  services: { id: string; name: string }[];
  categories: string[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const s = (k: string) => String(fd.get(k) ?? "");
    start(async () => {
      const r = await saveFaqAction({
        id: row?.id,
        question: s("question"),
        answer: s("answer"),
        category: s("category"),
        serviceId: s("serviceId"),
        featured: fd.get("featured") !== null,
        published: fd.get("published") !== null,
      });
      if (!r.ok) return setError(r.error);
      toast.success("FAQ saved");
      onClose();
      router.refresh();
    });
  };
  const remove = () =>
    row &&
    window.confirm("Delete this FAQ?") &&
    start(async () => {
      await deleteFaqAction(row.id);
      onClose();
      router.refresh();
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{row ? "Edit FAQ" : "New FAQ"}</DialogTitle>
          <DialogDescription>
            Answers appear on /faq (and the home page when featured). Links: [label](/path), bold:
            **text**.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <label className={labelClass}>
            Question
            <input
              name="question"
              className={inputClass}
              defaultValue={row?.question}
              required
              maxLength={300}
            />
          </label>
          <label className={labelClass}>
            Answer
            <textarea
              name="answer"
              className={textareaClass}
              rows={5}
              defaultValue={row?.answer}
              required
              maxLength={3000}
            />
          </label>
          <label className={labelClass}>
            Topic
            <input
              name="category"
              className={inputClass}
              list="faq-topics"
              defaultValue={row?.category ?? categories[0] ?? ""}
              required
              maxLength={60}
            />
            <datalist id="faq-topics">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label className={labelClass}>
            Service (optional)
            <select name="serviceId" className={inputClass} defaultValue={row?.serviceId ?? ""}>
              <option value="">General</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
            <input
              type="checkbox"
              name="featured"
              defaultChecked={row?.featured}
              className="size-5 accent-green"
            />
            Feature on the home page
          </label>
          <label className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
            <input
              type="checkbox"
              name="published"
              defaultChecked={row?.published ?? true}
              className="size-5 accent-green"
            />
            Published
          </label>
          {error && (
            <p role="alert" className="text-coral">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-between gap-2">
            {row ? (
              <button type="button" className={dangerBtn} onClick={remove} disabled={pending}>
                Delete
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button type="button" className={secondaryBtn} onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className={primaryBtn} disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
function group(rows: FaqRow[]) {
  const map = new Map<string, FaqRow[]>();
  for (const r of rows) map.set(r.category, [...(map.get(r.category) ?? []), r]);
  return [...map.entries()].map(([category, rs]) => ({ category, rows: rs }));
}
