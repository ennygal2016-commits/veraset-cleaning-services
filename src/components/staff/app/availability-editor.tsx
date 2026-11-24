"use client";

import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { setMyAvailabilityAction } from "@/server/actions/staff-app";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const toTime = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
type Block = { dayOfWeek: number; startMinute: number; endMinute: number };

/** One availability window per weekday (the office sees it when scheduling). */
export function AvailabilityEditor({ initial }: { initial: Block[] }) {
  const [rows, setRows] = React.useState(() =>
    DAYS.map((_, d) => {
      const b = initial.find((x) => x.dayOfWeek === d);
      return {
        on: Boolean(b),
        start: toTime(b?.startMinute ?? 480),
        end: toTime(b?.endMinute ?? 1020),
      };
    }),
  );
  const [pending, start] = React.useTransition();
  const set = (d: number, patch: Partial<(typeof rows)[number]>) =>
    setRows((r) => r.map((x, i) => (i === d ? { ...x, ...patch } : x)));
  const inputCls =
    "min-h-11 w-full rounded-input border border-line-strong bg-surface px-2 text-[15px] disabled:opacity-50";
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const blocks = rows.flatMap((r, d) =>
            r.on ? [{ dayOfWeek: d, startMinute: toMin(r.start), endMinute: toMin(r.end) }] : [],
          );
          const res = await setMyAvailabilityAction(blocks);
          if (!res.ok) toast.error(res.error);
          else toast.success("Availability saved");
        });
      }}
    >
      {rows.map((r, d) => (
        <fieldset key={DAYS[d]} className="grid grid-cols-[1fr_5.5rem_5.5rem] items-center gap-2">
          <legend className="sr-only">{DAYS[d]}</legend>
          <label className="flex min-h-11 items-center gap-2 text-[15px] font-semibold text-ink">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={r.on}
              onChange={(e) => set(d, { on: e.target.checked })}
            />
            {DAYS[d]!.slice(0, 3)}
          </label>
          <label className="sr-only" htmlFor={`av-s-${d}`}>
            {DAYS[d]} from
          </label>
          <input
            id={`av-s-${d}`}
            type="time"
            step={900}
            className={inputCls}
            disabled={!r.on}
            value={r.start}
            onChange={(e) => set(d, { start: e.target.value })}
          />
          <label className="sr-only" htmlFor={`av-e-${d}`}>
            {DAYS[d]} until
          </label>
          <input
            id={`av-e-${d}`}
            type="time"
            step={900}
            className={inputCls}
            disabled={!r.on}
            value={r.end}
            onChange={(e) => set(d, { end: e.target.value })}
          />
        </fieldset>
      ))}
      <Button type="submit" variant="secondary" disabled={pending} className="mt-1">
        {pending ? "Saving…" : "Save availability"}
      </Button>
    </form>
  );
}
