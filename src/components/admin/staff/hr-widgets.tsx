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
import { decideTimeOffAction, moveApplicantAction } from "@/server/actions/staff";

const sel =
  "min-h-11 w-full rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green";
const STAGES = [
  ["APPLIED", "Applied"],
  ["PHONE_SCREEN", "Phone screen"],
  ["INTERVIEW", "Interview"],
  ["BACKGROUND_CHECK", "Background check"],
  ["TRIAL_SHIFT", "Trial shift"],
  ["HIRED", "Hired"],
  ["REJECTED", "Rejected"],
] as const;

/** Stage picker on an applicant card. Hiring confirms first (it creates the login); rejecting asks why. */
export function StageMover({
  staffId,
  name,
  stage,
}: {
  staffId: string;
  name: string;
  stage: string;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [ask, setAsk] = React.useState<null | "HIRED" | "REJECTED">(null);
  const [reason, setReason] = React.useState("");
  const move = (to: string, why?: string) =>
    start(async () => {
      const r = await moveApplicantAction(staffId, to as "APPLIED", why);
      if (!r.ok) return void toast.error(r.error);
      toast.success(
        to === "HIRED"
          ? `${name} hired — welcome and set-password emails sent`
          : `${name} moved to ${STAGES.find(([k]) => k === to)?.[1]}`,
      );
      setAsk(null);
      router.refresh();
    });
  if (stage === "HIRED" || stage === "REJECTED") return null;
  return (
    <>
      <label className="sr-only" htmlFor={`stage-${staffId}`}>
        Move {name} to stage
      </label>
      <select
        id={`stage-${staffId}`}
        className={sel}
        value={stage}
        disabled={pending}
        onChange={(e) =>
          e.target.value === "HIRED" || e.target.value === "REJECTED"
            ? (setReason(""), setAsk(e.target.value))
            : move(e.target.value)
        }
      >
        {STAGES.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      <Dialog open={Boolean(ask)} onOpenChange={(o) => !o && setAsk(null)}>
        <DialogContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              move(ask!, ask === "REJECTED" ? reason : undefined);
            }}
          >
            <DialogHeader>
              <DialogTitle>{ask === "HIRED" ? `Hire ${name}?` : `Reject ${name}`}</DialogTitle>
              <DialogDescription>
                {ask === "HIRED"
                  ? "This turns on their staff login (cleaner role), emails them a welcome and a link to set a password, assigns an employee number and starts onboarding."
                  : "The reason is kept with the application."}
              </DialogDescription>
            </DialogHeader>
            {ask === "REJECTED" && (
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
                Reason
                <input className={sel} value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
            )}
            <DialogFooter>
              <Button
                type="submit"
                variant={ask === "REJECTED" ? "destructive" : "primary"}
                disabled={pending || (ask === "REJECTED" && reason.trim().length < 3)}
              >
                {ask === "HIRED" ? "Hire" : "Reject"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function TimeOffDecision({ requestId }: { requestId: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const go = (approve: boolean) =>
    start(async () => {
      const r = await decideTimeOffAction(requestId, approve);
      if (!r.ok) return void toast.error(r.error);
      toast.success(
        approve
          ? `Approved${r.clashes ? ` — ${r.clashes} booked visit${r.clashes === 1 ? "" : "s"} now show a conflict on the schedule` : ""}`
          : "Declined",
      );
      router.refresh();
    });
  return (
    <span className="flex gap-2">
      <Button size="sm" disabled={pending} onClick={() => go(true)}>
        Approve
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => go(false)}>
        Decline
      </Button>
    </span>
  );
}
