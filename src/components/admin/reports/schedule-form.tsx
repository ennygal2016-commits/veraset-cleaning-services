"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { saveScheduleAction } from "@/server/actions/reports";

const control =
  "min-h-11 w-full rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-green";
const label = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export type ScheduleUser = { id: string; name: string; email: string; permissions: string[] };

/** New scheduled report. Recipients list only shows people who can see the chosen report. */
export function ScheduleForm({
  reports,
  users,
  initialReport,
  initialParams,
}: {
  reports: { key: string; title: string; permission: string }[];
  users: ScheduleUser[];
  initialReport: string;
  initialParams: Record<string, string>;
}) {
  const router = useRouter();
  const [report, setReport] = React.useState(initialReport || reports[0]?.key || "");
  const [frequency, setFrequency] = React.useState<"WEEKLY" | "MONTHLY">("WEEKLY");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const def = reports.find((r) => r.key === report);
  const eligible = users.filter((u) => def && u.permissions.includes(def.permission));
  const params = report === initialReport ? initialParams : {};

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const r = await saveScheduleAction({
        name: String(fd.get("name") ?? ""),
        reportKey: report,
        params,
        frequency,
        weekday: frequency === "WEEKLY" ? Number(fd.get("weekday")) : null,
        monthDay: frequency === "MONTHLY" ? Number(fd.get("monthDay")) : null,
        hour: Number(fd.get("hour")),
        recipientIds: fd.getAll("recipients").map(String),
        active: true,
      });
      if (!r.ok) return setError(r.error);
      setError(null);
      toast.success(
        `Scheduled — first send ${new Date(r.nextRunAt).toLocaleString("en-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" })}`,
      );
      router.refresh();
    });
  };

  return (
    <form
      onSubmit={submit}
      className="grid gap-4 rounded-card-admin border border-line bg-surface p-5 md:grid-cols-2"
      aria-label="New scheduled report"
    >
      <label className={label}>
        Name
        <input
          name="name"
          required
          maxLength={100}
          defaultValue={
            def ? `${def.title} — ${frequency === "WEEKLY" ? "weekly" : "monthly"}` : ""
          }
          key={`${report}-${frequency}`}
          className={control}
        />
      </label>
      <label className={label}>
        Report
        <select value={report} onChange={(e) => setReport(e.target.value)} className={control}>
          {reports.map((r) => (
            <option key={r.key} value={r.key}>
              {r.title}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm font-semibold text-ink-2">Frequency</legend>
        {(["WEEKLY", "MONTHLY"] as const).map((f) => (
          <label key={f} className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
            <input
              type="radio"
              name="frequency"
              checked={frequency === f}
              onChange={() => setFrequency(f)}
              className="size-5 accent-green"
            />
            {f === "WEEKLY"
              ? "Weekly (covers the previous Monday–Sunday)"
              : "Monthly (covers the previous month)"}
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        {frequency === "WEEKLY" ? (
          <label className={label}>
            Send on
            <select name="weekday" defaultValue="1" className={control}>
              {DAYS.map((d, i) => (
                <option key={d} value={i + 1}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className={label}>
            Day of month
            <select name="monthDay" defaultValue="1" className={control}>
              {Array.from({ length: 28 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={label}>
          Time (Toronto)
          <select name="hour" defaultValue="7" className={control}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>{`${String(h).padStart(2, "0")}:00`}</option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="md:col-span-2">
        <legend className="mb-1 text-sm font-semibold text-ink-2">
          Recipients (people who can see this report)
        </legend>
        <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {eligible.map((u) => (
            <label key={u.id} className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
              <input
                type="checkbox"
                name="recipients"
                value={u.id}
                className="size-5 accent-green"
              />
              <span>
                {u.name}
                <span className="block text-xs text-ink-muted">{u.email}</span>
              </span>
            </label>
          ))}
          {!eligible.length && <p className="text-ink-2">Nobody else can see this report.</p>}
        </div>
      </fieldset>
      {Object.keys(params).length > 0 && (
        <p className="text-sm text-ink-2 md:col-span-2">
          Uses the filters from the report you came from:{" "}
          {Object.entries(params)
            .map(([k, v]) => `${k}=${v}`)
            .join(", ")}
        </p>
      )}
      {error && (
        <p role="alert" className="text-coral md:col-span-2">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex min-h-11 items-center justify-center rounded-pill bg-green px-5 text-[15px] font-semibold text-white hover:bg-green-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green disabled:opacity-60 md:w-fit"
      >
        {pending ? "Saving…" : "Create schedule"}
      </button>
    </form>
  );
}
