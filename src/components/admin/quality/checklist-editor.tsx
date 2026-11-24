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
import { ArrowDown, ArrowUp, Camera, GripVertical, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { archiveChecklistAction, saveChecklistAction } from "@/server/actions/support";

import { nativeSelectClass as sel } from "../leads/native-select";

type Item = { key: string; id?: string; label: string; requiresPhoto: boolean; isAddOn: boolean };
type Room = { key: string; name: string; items: Item[] };
export type EditorTemplate = {
  id?: string;
  name: string;
  description: string;
  serviceId: string;
  active: boolean;
  isDefault: boolean;
  propertyLabel: string | null;
  items: { id: string; room: string; label: string; requiresPhoto: boolean; isAddOn: boolean }[];
};

const k = () => Math.random().toString(36).slice(2, 10);
function group(items: EditorTemplate["items"]): Room[] {
  const rooms: Room[] = [];
  for (const i of items) {
    let r = rooms.find((x) => x.name === i.room);
    if (!r) rooms.push((r = { key: k(), name: i.room, items: [] }));
    r.items.push({
      key: i.id,
      id: i.id,
      label: i.label,
      requiresPhoto: i.requiresPhoto,
      isAddOn: i.isAddOn,
    });
  }
  return rooms.length
    ? rooms
    : [
        {
          key: k(),
          name: "Kitchen",
          items: [{ key: k(), label: "", requiresPhoto: false, isAddOn: false }],
        },
      ];
}

function Sortable({
  id,
  children,
  label,
}: {
  id: string;
  label: string;
  children: (handle: React.ReactNode) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  const handle = (
    <button
      type="button"
      {...attributes}
      {...listeners}
      aria-label={`Drag ${label}`}
      className="grid size-11 shrink-0 cursor-grab place-items-center rounded-lg text-ink-muted hover:bg-neutral-tint focus-visible:outline-2 focus-visible:outline-green"
    >
      <GripVertical aria-hidden className="size-5" />
    </button>
  );
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(isDragging && "relative z-10 opacity-80")}
    >
      {children(handle)}
    </li>
  );
}

/** Rooms and their tasks: drag (or the arrow buttons) to reorder, mark photo-required, save the whole list. */
export function ChecklistEditor({
  template,
  services,
}: {
  template: EditorTemplate;
  services: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [meta, setMeta] = React.useState({
    name: template.name,
    description: template.description,
    serviceId: template.serviceId,
    active: template.active,
    isDefault: template.isDefault,
  });
  const [rooms, setRooms] = React.useState<Room[]>(() => group(template.items));
  const [pending, start] = React.useTransition();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const setRoom = (rk: string, f: (r: Room) => Room) =>
    setRooms((rs) => rs.map((r) => (r.key === rk ? f(r) : r)));
  const move = <T,>(list: T[], i: number, d: number) =>
    i + d < 0 || i + d >= list.length ? list : arrayMove(list, i, i + d);
  const onRoomsDrag = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    setRooms((rs) =>
      arrayMove(
        rs,
        rs.findIndex((r) => r.key === e.active.id),
        rs.findIndex((r) => r.key === e.over!.id),
      ),
    );
  };
  const onItemsDrag = (rk: string) => (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    setRoom(rk, (r) => ({
      ...r,
      items: arrayMove(
        r.items,
        r.items.findIndex((i) => i.key === e.active.id),
        r.items.findIndex((i) => i.key === e.over!.id),
      ),
    }));
  };
  const total = rooms.reduce((s, r) => s + r.items.length, 0);
  const photos = rooms.reduce((s, r) => s + r.items.filter((i) => i.requiresPhoto).length, 0);
  const save = () =>
    start(async () => {
      const items = rooms.flatMap((r) =>
        r.items.map((i) => ({
          id: i.id,
          room: r.name.trim(),
          label: i.label.trim(),
          requiresPhoto: i.requiresPhoto,
          isAddOn: i.isAddOn,
        })),
      );
      const r = await saveChecklistAction({ id: template.id, ...meta, items });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Saved");
      if (!template.id && r.id) router.push(`/admin/quality/checklists/${r.id}`);
      else router.refresh();
    });
  const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      aria-label="Checklist editor"
    >
      <section className="grid gap-3 rounded-card-admin border border-line bg-surface p-4 sm:grid-cols-2">
        <label className={field}>
          Name
          <input
            required
            className={sel}
            value={meta.name}
            onChange={(e) => setMeta({ ...meta, name: e.target.value })}
            maxLength={80}
          />
        </label>
        {template.propertyLabel ? (
          <p className="text-[15px] text-ink-2 sm:pt-6">
            Only for <strong className="text-ink">{template.propertyLabel}</strong>
          </p>
        ) : (
          <label className={field}>
            Service
            <select
              className={sel}
              value={meta.serviceId}
              onChange={(e) => setMeta({ ...meta, serviceId: e.target.value })}
            >
              <option value="">Any service</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={`${field} sm:col-span-2`}>
          Description
          <input
            className={sel}
            value={meta.description}
            onChange={(e) => setMeta({ ...meta, description: e.target.value })}
            maxLength={300}
          />
        </label>
        <div className="flex flex-wrap gap-4 sm:col-span-2">
          <label className="flex min-h-11 items-center gap-2 text-[15px]">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={meta.active}
              onChange={(e) => setMeta({ ...meta, active: e.target.checked })}
            />{" "}
            Active
          </label>
          {!template.propertyLabel && (
            <label className="flex min-h-11 items-center gap-2 text-[15px]">
              <input
                type="checkbox"
                className="size-5 accent-green"
                checked={meta.isDefault}
                disabled={!meta.serviceId}
                onChange={(e) => setMeta({ ...meta, isDefault: e.target.checked })}
              />{" "}
              Default checklist for this service
            </label>
          )}
        </div>
      </section>

      <p className="text-sm text-ink-2" aria-live="polite">
        {rooms.length} room{rooms.length === 1 ? "" : "s"} · {total} task{total === 1 ? "" : "s"} ·{" "}
        {photos} need a photo
      </p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onRoomsDrag}>
        <SortableContext items={rooms.map((r) => r.key)} strategy={verticalListSortingStrategy}>
          <ol className="flex flex-col gap-4" aria-label="Rooms">
            {rooms.map((room, ri) => (
              <Sortable key={room.key} id={room.key} label={`room ${room.name || ri + 1}`}>
                {(handle) => (
                  <section
                    className="flex flex-col gap-2 rounded-card-admin border border-line bg-surface p-3"
                    data-room={room.name}
                  >
                    <div className="flex flex-wrap items-center gap-1">
                      {handle}
                      <label className="sr-only" htmlFor={`room-${room.key}`}>
                        Room name
                      </label>
                      <input
                        id={`room-${room.key}`}
                        required
                        value={room.name}
                        onChange={(e) => setRoom(room.key, (r) => ({ ...r, name: e.target.value }))}
                        maxLength={60}
                        placeholder="Room"
                        className={`${sel} w-auto flex-1 font-semibold`}
                      />
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Move ${room.name} up`}
                        onClick={() => setRooms((rs) => move(rs, ri, -1))}
                        disabled={ri === 0}
                      >
                        <ArrowUp aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Move ${room.name} down`}
                        onClick={() => setRooms((rs) => move(rs, ri, 1))}
                        disabled={ri === rooms.length - 1}
                      >
                        <ArrowDown aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Remove ${room.name}`}
                        onClick={() => setRooms((rs) => rs.filter((r) => r.key !== room.key))}
                        disabled={rooms.length === 1}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragEnd={onItemsDrag(room.key)}
                    >
                      <SortableContext
                        items={room.items.map((i) => i.key)}
                        strategy={verticalListSortingStrategy}
                      >
                        <ul
                          className="flex flex-col gap-1 pl-2"
                          aria-label={`Tasks in ${room.name}`}
                        >
                          {room.items.map((item, ii) => (
                            <Sortable
                              key={item.key}
                              id={item.key}
                              label={item.label || `task ${ii + 1}`}
                            >
                              {(h) => (
                                <div
                                  className="flex flex-wrap items-center gap-1 rounded-xl px-1 py-1 hover:bg-admin-ground"
                                  data-task={item.label}
                                >
                                  {h}
                                  <label className="sr-only" htmlFor={`t-${item.key}`}>
                                    Task
                                  </label>
                                  <input
                                    id={`t-${item.key}`}
                                    required
                                    value={item.label}
                                    maxLength={200}
                                    placeholder="Task"
                                    onChange={(e) =>
                                      setRoom(room.key, (r) => ({
                                        ...r,
                                        items: r.items.map((x) =>
                                          x.key === item.key ? { ...x, label: e.target.value } : x,
                                        ),
                                      }))
                                    }
                                    className={`${sel} w-auto min-w-48 flex-1`}
                                  />
                                  <label
                                    className={cn(
                                      "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-pill border px-3 text-sm font-semibold",
                                      item.requiresPhoto
                                        ? "border-green bg-green-tint text-green-dark"
                                        : "border-line-strong text-ink-2",
                                    )}
                                  >
                                    <input
                                      type="checkbox"
                                      className="sr-only"
                                      checked={item.requiresPhoto}
                                      onChange={(e) =>
                                        setRoom(room.key, (r) => ({
                                          ...r,
                                          items: r.items.map((x) =>
                                            x.key === item.key
                                              ? { ...x, requiresPhoto: e.target.checked }
                                              : x,
                                          ),
                                        }))
                                      }
                                    />
                                    <Camera aria-hidden className="size-4" /> Photo
                                    {item.requiresPhoto ? " required" : ""}
                                  </label>
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label={`Move ${item.label || "task"} up`}
                                    onClick={() =>
                                      setRoom(room.key, (r) => ({
                                        ...r,
                                        items: move(r.items, ii, -1),
                                      }))
                                    }
                                    disabled={ii === 0}
                                  >
                                    <ArrowUp aria-hidden />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label={`Move ${item.label || "task"} down`}
                                    onClick={() =>
                                      setRoom(room.key, (r) => ({
                                        ...r,
                                        items: move(r.items, ii, 1),
                                      }))
                                    }
                                    disabled={ii === room.items.length - 1}
                                  >
                                    <ArrowDown aria-hidden />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label={`Remove ${item.label || "task"}`}
                                    onClick={() =>
                                      setRoom(room.key, (r) => ({
                                        ...r,
                                        items: r.items.filter((x) => x.key !== item.key),
                                      }))
                                    }
                                  >
                                    <Trash2 aria-hidden />
                                  </Button>
                                </div>
                              )}
                            </Sortable>
                          ))}
                        </ul>
                      </SortableContext>
                    </DndContext>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="w-fit"
                      onClick={() =>
                        setRoom(room.key, (r) => ({
                          ...r,
                          items: [
                            ...r.items,
                            { key: k(), label: "", requiresPhoto: false, isAddOn: false },
                          ],
                        }))
                      }
                    >
                      <Plus aria-hidden /> Add task to {room.name || "room"}
                    </Button>
                  </section>
                )}
              </Sortable>
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            setRooms((rs) => [
              ...rs,
              {
                key: k(),
                name: "",
                items: [{ key: k(), label: "", requiresPhoto: false, isAddOn: false }],
              },
            ])
          }
        >
          <Plus aria-hidden /> Add room
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save checklist"}
        </Button>
        {template.id && !template.isDefault && (
          <Button
            type="button"
            variant="ghost"
            className="text-coral"
            disabled={pending}
            onClick={() =>
              start(async () => {
                if (
                  !window.confirm(
                    "Archive this checklist? Properties using it go back to their service default.",
                  )
                )
                  return;
                const r = await archiveChecklistAction(template.id!);
                if (!r.ok) return void toast.error(r.error);
                toast.success("Archived");
                router.push("/admin/quality/checklists");
              })
            }
          >
            Archive
          </Button>
        )}
      </div>
    </form>
  );
}
