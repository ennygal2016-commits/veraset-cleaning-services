"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { createInspectionAction } from "@/server/actions/support";

import { nativeSelectClass as sel } from "../leads/native-select";

type Job = { id: string; label: string; tasks: { id: string; room: string; label: string }[] };

/** Office inspection: choose a visit, mark each task pass/fail (score = % passed) or give a 0–100 score, notes and photos. */
export function InspectionForm({ jobs }: { jobs: Job[] }) {
  const router = useRouter();
  const [jobId, setJobId] = React.useState(jobs[0]?.id ?? "");
  const [marks, setMarks] = React.useState<Record<string, boolean>>({});
  const [score, setScore] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const job = jobs.find((j) => j.id === jobId);
  const marked = Object.entries(marks).filter(([id]) => job?.tasks.some((t) => t.id === id));
  const computed = marked.length
    ? Math.round((marked.filter(([, p]) => p).length / marked.length) * 100)
    : null;
  const rooms = [...new Set(job?.tasks.map((t) => t.room))];
  if (!jobs.length)
    return <p className="text-ink-2">No visits from the last 14 days to inspect yet.</p>;
  return (
    <form
      aria-label="New inspection"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("results", JSON.stringify(marked.map(([taskId, pass]) => ({ taskId, pass }))));
        start(async () => {
          const r = await createInspectionAction(fd);
          if (!r.ok) return setError(r.error);
          toast.success(`Inspection saved: ${r.score}/100`);
          setMarks({});
          setScore("");
          (e.target as HTMLFormElement).reset();
          setError(null);
          router.refresh();
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Visit
        <select
          name="jobId"
          className={sel}
          value={jobId}
          onChange={(e) => {
            setJobId(e.target.value);
            setMarks({});
          }}
        >
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.label}
            </option>
          ))}
        </select>
      </label>
      {job && job.tasks.length > 0 ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-semibold text-ink-2">
            Tasks: pass or fail ({marked.length}/{job.tasks.length} marked)
          </legend>
          {rooms.map((room) => (
            <div key={room} className="flex flex-col gap-1">
              <h3 className="text-sm font-bold text-ink">{room}</h3>
              <ul className="flex flex-col gap-1">
                {job.tasks
                  .filter((t) => t.room === room)
                  .map((t) => (
                    <li
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-2 py-1 hover:bg-admin-ground"
                    >
                      <span className="text-[15px]">{t.label}</span>
                      <span
                        className="flex gap-1"
                        role="group"
                        aria-label={`Result for ${t.label}`}
                      >
                        {[true, false].map((pass) => (
                          <button
                            key={String(pass)}
                            type="button"
                            aria-pressed={marks[t.id] === pass}
                            onClick={() => setMarks((m) => ({ ...m, [t.id]: pass }))}
                            className={cn(
                              "inline-flex min-h-11 items-center gap-1 rounded-pill border px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-green",
                              marks[t.id] === pass
                                ? pass
                                  ? "border-green bg-green-tint text-green-dark"
                                  : "border-coral bg-coral-tint text-coral"
                                : "border-line-strong text-ink-2",
                            )}
                          >
                            {pass ? (
                              <Check aria-hidden className="size-4" />
                            ) : (
                              <X aria-hidden className="size-4" />
                            )}{" "}
                            {pass ? "Pass" : "Fail"}
                          </button>
                        ))}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </fieldset>
      ) : (
        <p className="text-sm text-ink-2">
          This visit has no checklist yet; give an overall score.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Overall score (0–100){computed !== null ? `, or leave blank for ${computed}` : ""}
          <input
            name="score"
            type="number"
            min={0}
            max={100}
            value={score}
            onChange={(e) => setScore(e.target.value)}
            className={sel}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Photos (up to 8)
          <input
            type="file"
            name="photos"
            accept="image/jpeg,image/png,image/webp,image/heic"
            multiple
            className="min-h-11 text-[15px]"
          />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Notes
        <textarea name="notes" rows={3} maxLength={2000} className={`${sel} py-2`} />
      </label>
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" className="w-fit" disabled={pending}>
        {pending
          ? "Saving…"
          : `Save inspection${score ? ` (${score})` : computed !== null ? ` (${computed})` : ""}`}
      </Button>
    </form>
  );
}
