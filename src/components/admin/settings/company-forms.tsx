"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ActionButton } from "@/components/admin/marketing/action-button";
import { inputClass, labelClass, primaryBtn } from "@/components/admin/marketing/ui";
import { DAY_KEYS, DAY_LABELS, fromMinutes, toMinutes } from "@/lib/settings/schemas";
import {
  addHolidayAction,
  deleteHolidayAction,
  saveSettingAction,
  updateHolidayAction,
} from "@/server/actions/settings";

type Hours = Record<string, [number, number] | null>;

/** Opening hours per weekday (stored as minutes after midnight; unticked = closed). */
export function HoursForm({ value, canEdit }: { value: Hours; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [rows, setRows] = React.useState(() =>
    Object.fromEntries(
      DAY_KEYS.map((d) => [
        d,
        {
          open: Boolean(value[d]),
          from: fromMinutes(value[d]?.[0] ?? 480),
          to: fromMinutes(value[d]?.[1] ?? 1140),
        },
      ]),
    ),
  );
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next = Object.fromEntries(
      DAY_KEYS.map((d) => [
        d,
        rows[d]!.open ? [toMinutes(rows[d]!.from), toMinutes(rows[d]!.to)] : null,
      ]),
    );
    start(async () => {
      const r = await saveSettingAction("company.hours", next);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.changed ? "Hours saved" : "No changes");
      router.refresh();
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <fieldset disabled={!canEdit || pending} className="flex flex-col gap-2">
        <legend className="sr-only">Business hours</legend>
        {DAY_KEYS.map((d) => {
          const r = rows[d]!;
          const set = (patch: Partial<typeof r>) =>
            setRows((s) => ({ ...s, [d]: { ...r, ...patch } }));
          return (
            <div key={d} className="flex flex-wrap items-center gap-3">
              <label className="flex min-h-11 w-40 items-center gap-2 font-semibold text-ink">
                <input
                  type="checkbox"
                  className="size-5 accent-green"
                  checked={r.open}
                  onChange={(e) => set({ open: e.target.checked })}
                />
                {DAY_LABELS[d]}
              </label>
              {r.open ? (
                <>
                  <label className="sr-only" htmlFor={`h-${d}-from`}>
                    {DAY_LABELS[d]} opens
                  </label>
                  <input
                    id={`h-${d}-from`}
                    type="time"
                    className={`${inputClass} w-32`}
                    value={r.from}
                    onChange={(e) => set({ from: e.target.value })}
                    required
                  />
                  <span aria-hidden className="text-ink-2">
                    to
                  </span>
                  <label className="sr-only" htmlFor={`h-${d}-to`}>
                    {DAY_LABELS[d]} closes
                  </label>
                  <input
                    id={`h-${d}-to`}
                    type="time"
                    className={`${inputClass} w-32`}
                    value={r.to}
                    onChange={(e) => set({ to: e.target.value })}
                    required
                  />
                </>
              ) : (
                <span className="text-ink-2">Closed</span>
              )}
            </div>
          );
        })}
      </fieldset>
      {canEdit && (
        <div>
          <button type="submit" className={primaryBtn} disabled={pending}>
            {pending ? "Saving…" : "Save hours"}
          </button>
        </div>
      )}
    </form>
  );
}

type Holiday = { id: string; date: string; name: string; isStatutory: boolean; closed: boolean };

/** Statutory holidays (ESA pay + holiday surcharge) and closures (no booking slots). */
export function HolidayManager({ items, canEdit }: { items: Holiday[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [form, setForm] = React.useState({ date: "", name: "", isStatutory: true, closed: false });
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await addHolidayAction(form);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Holiday added");
      setForm({ date: "", name: "", isStatutory: true, closed: false });
      router.refresh();
    });
  };
  const fmt = (ymd: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(`${ymd}T00:00:00Z`));
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y divide-line rounded-card-admin border border-line">
        {items.map((h) => (
          <li
            key={h.id}
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
            data-holiday={h.name}
          >
            <span>
              <span className="font-semibold text-ink">{h.name}</span>{" "}
              <span className="text-ink-2">· {fmt(h.date)}</span>
            </span>
            <span className="flex flex-wrap items-center gap-1">
              <label className="flex min-h-11 items-center gap-2 px-2 text-sm text-ink">
                <input
                  type="checkbox"
                  className="size-5 accent-green"
                  checked={h.isStatutory}
                  disabled={!canEdit}
                  onChange={(e) =>
                    start(async () => {
                      const r = await updateHolidayAction(h.id, { isStatutory: e.target.checked });
                      if (!r.ok) toast.error(r.error);
                      router.refresh();
                    })
                  }
                />
                Statutory
              </label>
              <label className="flex min-h-11 items-center gap-2 px-2 text-sm text-ink">
                <input
                  type="checkbox"
                  className="size-5 accent-green"
                  checked={h.closed}
                  disabled={!canEdit}
                  onChange={(e) =>
                    start(async () => {
                      const r = await updateHolidayAction(h.id, { closed: e.target.checked });
                      if (!r.ok) toast.error(r.error);
                      router.refresh();
                    })
                  }
                />
                Closed
              </label>
              {canEdit && (
                <ActionButton
                  label="Remove"
                  tone="danger"
                  srLabel={h.name}
                  confirm={`Remove ${h.name}?`}
                  success="Removed"
                  run={() => deleteHolidayAction(h.id)}
                />
              )}
            </span>
          </li>
        ))}
        {!items.length && <li className="px-4 py-6 text-ink-2">No upcoming holidays.</li>}
      </ul>
      {canEdit && (
        <form onSubmit={add} aria-label="Add a holiday" className="flex flex-wrap items-end gap-3">
          <label className={labelClass}>
            Date
            <input
              type="date"
              required
              className={inputClass}
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </label>
          <label className={`${labelClass} min-w-56 flex-1`}>
            Name
            <input
              required
              minLength={2}
              maxLength={80}
              className={inputClass}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={form.isStatutory}
              onChange={(e) => setForm({ ...form, isStatutory: e.target.checked })}
            />
            Statutory
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={form.closed}
              onChange={(e) => setForm({ ...form, closed: e.target.checked })}
            />
            Closed
          </label>
          <button type="submit" className={primaryBtn} disabled={pending}>
            Add holiday
          </button>
        </form>
      )}
    </div>
  );
}
