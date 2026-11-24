"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { formatCents } from "@/lib/money";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OptionCard } from "@/components/ui/option-card";
import {
  changeFrequencyAction,
  pausePlanAction,
  resumePlanAction,
} from "@/server/actions/portal-bookings";

const FREQS = [
  ["WEEKLY", "Weekly"],
  ["BIWEEKLY", "Bi-weekly"],
  ["EVERY_4_WEEKS", "Every 4 weeks"],
] as const;
type Freq = (typeof FREQS)[number][0];

export function PlanActions({
  planId,
  status,
  frequency,
}: {
  planId: string;
  status: "ACTIVE" | "PAUSED" | "ENDED";
  frequency: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState<null | "pause" | "change">(null);
  const [resumeOn, setResumeOn] = React.useState("");
  const [freq, setFreq] = React.useState<Freq>(
    (FREQS.find(([k]) => k === frequency)?.[0] ?? "BIWEEKLY") as Freq,
  );
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const min = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const max = new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10);
  const close = () => {
    setOpen(null);
    setError(null);
  };

  const pause = () =>
    start(async () => {
      const r = await pausePlanAction(planId, resumeOn);
      if (!r.ok) return setError(r.error);
      toast.success(
        `Plan paused. ${r.skipped} visit${r.skipped === 1 ? "" : "s"} skipped${r.kept ? `; ${r.kept} visit within 48 hours stays booked` : ""}.`,
      );
      close();
      router.refresh();
    });
  const change = () =>
    start(async () => {
      const r = await changeFrequencyAction(planId, freq);
      if (!r.ok) return setError(r.error);
      toast.success(`Plan updated: ${formatCents(r.priceCents)} per visit.`);
      close();
      router.refresh();
    });
  const resume = () =>
    start(async () => {
      const r = await resumePlanAction(planId);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success("Welcome back — your plan is active again.");
      router.refresh();
    });

  return (
    <div className="flex flex-wrap gap-2.5">
      <Button size="sm" variant="secondary" onClick={() => setOpen("change")}>
        Change
      </Button>
      {status === "PAUSED" ? (
        <Button size="sm" variant="secondary" onClick={resume} disabled={pending}>
          Resume now
        </Button>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => setOpen("pause")}>
          Pause
        </Button>
      )}

      <Dialog open={open === "pause"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pause your plan</DialogTitle>
            <DialogDescription>
              Visits before your resume date are skipped at no charge. A visit within the next 48
              hours stays booked.
            </DialogDescription>
          </DialogHeader>
          <label className="flex flex-col gap-2 text-sm font-semibold text-ink">
            Resume on
            <Input
              type="date"
              min={min}
              max={max}
              value={resumeOn}
              onChange={(e) => setResumeOn(e.target.value)}
              required
            />
          </label>
          {error && (
            <p role="alert" className="font-medium text-coral">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button onClick={pause} disabled={!resumeOn || pending}>
              {pending ? "Pausing…" : "Pause plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={open === "change"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change how often</DialogTitle>
            <DialogDescription>
              Your per-visit price is recalculated with the current plan discount.
            </DialogDescription>
          </DialogHeader>
          <div role="group" aria-label="Frequency" className="grid gap-2.5 sm:grid-cols-3">
            {FREQS.map(([k, label]) => (
              <OptionCard key={k} title={label} selected={freq === k} onClick={() => setFreq(k)} />
            ))}
          </div>
          {error && (
            <p role="alert" className="font-medium text-coral">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button onClick={change} disabled={pending || freq === frequency}>
              {pending ? "Saving…" : "Update plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
