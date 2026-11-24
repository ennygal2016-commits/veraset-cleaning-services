"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { recordInspectionAction } from "@/server/actions/staff-app";

type Task = { id: string; room: string; label: string };

/** Pass / fail per task (+ optional note); score = share passed. */
export function InspectionForm({ jobId, tasks }: { jobId: string; tasks: Task[] }) {
  const router = useRouter();
  const [marks, setMarks] = React.useState<Record<string, { pass: boolean; note: string }>>({});
  const [notes, setNotes] = React.useState("");
  const [pending, start] = React.useTransition();
  const rooms = [...new Set(tasks.map((t) => t.room))];
  const marked = Object.keys(marks).length;
  const passed = Object.values(marks).filter((m) => m.pass).length;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await recordInspectionAction(jobId, {
            results: Object.entries(marks).map(([taskId, m]) => ({
              taskId,
              pass: m.pass,
              note: m.note || undefined,
            })),
            notes: notes || undefined,
          });
          if (!r.ok) return void toast.error(r.error);
          toast.success(`Inspection saved · ${r.score}%`);
          router.push("/staff/team");
        });
      }}
    >
      {rooms.map((room) => (
        <fieldset key={room} className="flex flex-col gap-2">
          <legend className="mb-1 font-display text-lg font-bold text-ink">{room}</legend>
          {tasks
            .filter((t) => t.room === room)
            .map((t) => {
              const m = marks[t.id];
              return (
                <div key={t.id} className="rounded-card border border-line bg-surface p-3">
                  <p className="text-[15px] font-medium text-ink" id={`lbl-${t.id}`}>
                    {t.label}
                  </p>
                  <div
                    className="mt-2 grid grid-cols-2 gap-2"
                    role="radiogroup"
                    aria-labelledby={`lbl-${t.id}`}
                  >
                    {([true, false] as const).map((pass) => (
                      <button
                        key={String(pass)}
                        type="button"
                        role="radio"
                        aria-checked={m?.pass === pass}
                        onClick={() =>
                          setMarks((x) => ({ ...x, [t.id]: { pass, note: x[t.id]?.note ?? "" } }))
                        }
                        className={cn(
                          "min-h-11 rounded-pill border text-sm font-semibold focus-visible:outline-2 focus-visible:outline-green",
                          m?.pass === pass
                            ? pass
                              ? "border-green bg-green text-on-ink"
                              : "border-coral bg-coral text-on-ink"
                            : "border-line-strong bg-surface text-ink",
                        )}
                      >
                        {pass ? "Pass" : "Needs work"}
                      </button>
                    ))}
                  </div>
                  {m && !m.pass && (
                    <label className="mt-2 flex flex-col gap-1 text-sm font-semibold text-ink-2">
                      What needs work?
                      <input
                        className="min-h-11 rounded-input border border-line-strong px-3 text-[15px]"
                        maxLength={300}
                        value={m.note}
                        onChange={(e) =>
                          setMarks((x) => ({ ...x, [t.id]: { ...m, note: e.target.value } }))
                        }
                      />
                    </label>
                  )}
                </div>
              );
            })}
        </fieldset>
      ))}
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink-2">
        Overall notes
        <textarea
          className="min-h-24 rounded-input border border-line-strong bg-surface px-3 py-2 text-[15px]"
          maxLength={2000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <div className="sticky bottom-20 rounded-card border border-line bg-surface p-3 shadow-raised">
        <p className="mb-2 text-sm font-semibold text-ink-2" aria-live="polite">
          {marked} of {tasks.length} checked
          {marked ? ` · score ${Math.round((passed / marked) * 100)}%` : ""}
        </p>
        <Button type="submit" className="w-full" disabled={pending || !marked}>
          {pending ? "Saving…" : "Save inspection"}
        </Button>
      </div>
    </form>
  );
}
