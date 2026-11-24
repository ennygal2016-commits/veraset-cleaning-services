"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  editPlanAction,
  endPlanAction,
  pausePlanAction,
  resumePlanAction,
  skipVisitAction,
} from "@/server/actions/schedule";

import { sel } from "./job-forms";

type Plan = { id: string; status: string; frequency: string };
type Visit = {
  jobId: string;
  date: string;
  windowStartMinute: number;
  price: number;
  estimatedMinutes: number;
  editable: boolean;
};
const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Skip / pause / resume / end, and "Edit plan" which asks: this visit only, or this and all future visits. */
export function PlanActions({ plan, visit }: { plan: Plan; visit: Visit }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<null | "edit" | "pause" | "end" | "skip">(null);
  const [pending, start] = React.useTransition();
  const [edit, setEdit] = React.useState({
    scope: "visit" as "visit" | "future",
    time: hhmm(visit.windowStartMinute),
    price: visit.price.toFixed(2),
    estimatedMinutes: visit.estimatedMinutes,
    frequency: plan.frequency,
    date: visit.date,
  });
  const [resumeOn, setResumeOn] = React.useState("");
  const [lastVisit, setLastVisit] = React.useState(visit.date);
  const [reason, setReason] = React.useState("");
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error ?? "Couldn't save.");
      toast.success(ok);
      setDialog(null);
      router.refresh();
    });
  const close = (o: boolean) => !o && setDialog(null);
  return (
    <div className="flex flex-wrap gap-2">
      {visit.editable && plan.status === "ACTIVE" && (
        <Button size="sm" variant="secondary" onClick={() => setDialog("edit")}>
          Edit plan…
        </Button>
      )}
      {visit.editable && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setReason("");
            setDialog("skip");
          }}
        >
          Skip this visit
        </Button>
      )}
      {plan.status === "ACTIVE" && (
        <Button size="sm" variant="ghost" onClick={() => setDialog("pause")}>
          Pause plan
        </Button>
      )}
      {plan.status === "PAUSED" && (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => run(() => resumePlanAction(plan.id, visit.jobId), "Plan resumed")}
        >
          Resume plan
        </Button>
      )}
      {plan.status !== "ENDED" && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setReason("");
            setDialog("end");
          }}
        >
          End plan
        </Button>
      )}

      <Dialog open={dialog === "edit"} onOpenChange={close}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const [h, m] = edit.time.split(":").map(Number) as [number, number];
              run(
                () =>
                  editPlanAction(plan.id, {
                    scope: edit.scope,
                    jobId: visit.jobId,
                    windowStartMinute: h * 60 + m,
                    price: Number(edit.price),
                    estimatedMinutes: edit.estimatedMinutes,
                    ...(edit.scope === "future"
                      ? { frequency: edit.frequency as "WEEKLY", date: edit.date }
                      : {}),
                  }),
                edit.scope === "visit"
                  ? "This visit updated"
                  : "Plan updated from this visit on — publish the new schedule",
              );
            }}
          >
            <DialogHeader>
              <DialogTitle>Edit plan</DialogTitle>
              <DialogDescription>
                Apply the change to this visit only, or to this and all future visits.
              </DialogDescription>
            </DialogHeader>
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">Apply to</legend>
              {(["visit", "future"] as const).map((s) => (
                <label
                  key={s}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-input border border-line px-3 text-[15px] has-[:checked]:border-green has-[:checked]:bg-green-tint"
                >
                  <input
                    type="radio"
                    name="scope"
                    className="size-4 accent-green"
                    checked={edit.scope === s}
                    onChange={() => setEdit({ ...edit, scope: s })}
                  />
                  {s === "visit" ? `This visit only (${visit.date})` : "This and all future visits"}
                </label>
              ))}
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
                Arrival from
                <input
                  type="time"
                  step={900}
                  className={sel}
                  value={edit.time}
                  onChange={(e) => setEdit({ ...edit, time: e.target.value })}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
                Price before HST ($)
                <input
                  inputMode="decimal"
                  className={sel}
                  value={edit.price}
                  onChange={(e) => setEdit({ ...edit, price: e.target.value })}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
                Duration (min)
                <input
                  type="number"
                  step={15}
                  min={30}
                  className={sel}
                  value={edit.estimatedMinutes}
                  onChange={(e) => setEdit({ ...edit, estimatedMinutes: Number(e.target.value) })}
                />
              </label>
              {edit.scope === "future" && (
                <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
                  Frequency
                  <select
                    className={sel}
                    value={edit.frequency}
                    onChange={(e) => setEdit({ ...edit, frequency: e.target.value })}
                  >
                    <option value="WEEKLY">Weekly</option>
                    <option value="BIWEEKLY">Every 2 weeks</option>
                    <option value="EVERY_4_WEEKS">Every 4 weeks</option>
                    <option value="MONTHLY">Monthly</option>
                  </select>
                </label>
              )}
              {edit.scope === "future" && (
                <label className="col-span-2 flex flex-col gap-1 text-sm font-semibold text-ink-2">
                  Starting on (sets the weekday)
                  <input
                    type="date"
                    className={sel}
                    value={edit.date}
                    onChange={(e) => setEdit({ ...edit, date: e.target.value })}
                  />
                </label>
              )}
            </div>
            {edit.scope === "future" && (
              <p className="text-xs text-ink-muted">
                Future visits are rebuilt from this date. Visits you changed one by one keep their
                own settings. The new visits are drafts until you publish the schedule.
              </p>
            )}
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "skip"} onOpenChange={close}>
        <DialogContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => skipVisitAction(visit.jobId, reason), "Visit skipped");
            }}
          >
            <DialogHeader>
              <DialogTitle>Skip the {visit.date} visit</DialogTitle>
              <DialogDescription>
                The plan carries on; this date won&apos;t be regenerated.
              </DialogDescription>
            </DialogHeader>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Reason
              <input className={sel} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                Skip visit
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "pause"} onOpenChange={close}>
        <DialogContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => pausePlanAction(plan.id, resumeOn, visit.jobId),
                `Plan paused until ${resumeOn}`,
              );
            }}
          >
            <DialogHeader>
              <DialogTitle>Pause plan</DialogTitle>
              <DialogDescription>
                Visits before the resume date are cancelled; the plan restarts automatically.
              </DialogDescription>
            </DialogHeader>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Resume on
              <input
                type="date"
                className={sel}
                value={resumeOn}
                onChange={(e) => setResumeOn(e.target.value)}
              />
            </label>
            <DialogFooter>
              <Button type="submit" disabled={pending || !resumeOn}>
                Pause
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "end"} onOpenChange={close}>
        <DialogContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => endPlanAction(plan.id, lastVisit, reason, visit.jobId), "Plan ended");
            }}
          >
            <DialogHeader>
              <DialogTitle>End plan</DialogTitle>
              <DialogDescription>Visits after the last visit date are cancelled.</DialogDescription>
            </DialogHeader>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Last visit
              <input
                type="date"
                className={sel}
                value={lastVisit}
                onChange={(e) => setLastVisit(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Reason
              <input className={sel} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <DialogFooter>
              <Button
                type="submit"
                variant="destructive"
                disabled={pending || reason.trim().length < 3}
              >
                End plan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
