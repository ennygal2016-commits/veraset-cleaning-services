"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarClock, NotebookPen, SkipForward, XCircle } from "lucide-react";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  cancelAction,
  changeTermsAction,
  notesAction,
  rescheduleAction,
  rescheduleOptionsAction,
} from "@/server/actions/portal-bookings";

type Terms = { allowed: boolean; feeCents: number; insideWindow: boolean; freeUntil: string };
type Props = {
  jobId: string;
  onPlan: boolean;
  changeable: boolean;
  notes: string | null;
  tone?: "light" | "dark";
  showCancel?: boolean;
};

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

function FeeNotice({ terms }: { terms: Terms | null }) {
  if (!terms) return <p className="text-ink-2">Checking the change policy…</p>;
  if (!terms.allowed)
    return (
      <p className="font-medium text-coral">
        This visit can no longer be changed online. Please call us.
      </p>
    );
  return terms.feeCents > 0 ? (
    <p className="rounded-option bg-coral-tint px-4 py-3 font-medium text-coral">
      This is within the free-change window, so a late-change fee of{" "}
      <strong>{formatCents(terms.feeCents)}</strong> applies.
    </p>
  ) : (
    <p className="rounded-option bg-green-tint px-4 py-3 text-green-dark">
      No fee — changes are free until {when(terms.freeUntil)}.
    </p>
  );
}

function useTerms(jobId: string, open: boolean) {
  const [terms, setTerms] = React.useState<Terms | null>(null);
  React.useEffect(() => {
    if (!open) return setTerms(null);
    void changeTermsAction(jobId).then((r) =>
      setTerms(
        r.ok
          ? r
          : {
              allowed: false,
              feeCents: 0,
              insideWindow: true,
              freeUntil: new Date().toISOString(),
            },
      ),
    );
  }, [jobId, open]);
  return terms;
}

/** Reschedule · Skip/Cancel · Add notes, each confirming the policy fee first. */
export function BookingActions({
  jobId,
  onPlan,
  changeable,
  notes,
  tone = "light",
  showCancel = true,
}: Props) {
  const [dialog, setDialog] = React.useState<null | "reschedule" | "cancel" | "notes">(null);
  const variant = tone === "dark" ? "outline-on-ink" : "secondary";
  return (
    <div className="flex flex-wrap gap-2.5">
      {changeable && (
        <Button
          size="sm"
          variant={tone === "dark" ? "sun" : "primary"}
          onClick={() => setDialog("reschedule")}
        >
          <CalendarClock /> Reschedule
        </Button>
      )}
      {changeable && (onPlan || showCancel) && (
        <Button size="sm" variant={variant} onClick={() => setDialog("cancel")}>
          {onPlan ? <SkipForward /> : <XCircle />} {onPlan ? "Skip this visit" : "Cancel"}
        </Button>
      )}
      <Button size="sm" variant={variant} onClick={() => setDialog("notes")}>
        <NotebookPen /> {notes ? "Edit notes" : "Add notes"}
      </Button>
      <RescheduleDialog
        jobId={jobId}
        open={dialog === "reschedule"}
        onClose={() => setDialog(null)}
      />
      <CancelDialog
        jobId={jobId}
        kind={onPlan ? "skip" : "cancel"}
        open={dialog === "cancel"}
        onClose={() => setDialog(null)}
      />
      <NotesDialog
        jobId={jobId}
        notes={notes}
        open={dialog === "notes"}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}

type DialogProps = { jobId: string; open: boolean; onClose: () => void };
type Day = { date: string; windows: { start: string; label: string }[] };
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
const shift = (ymd: string, d: number) =>
  new Date(Date.parse(`${ymd}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
const dayLabel = (ymd: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", weekday: "short", day: "numeric" }).format(
    new Date(`${ymd}T12:00:00Z`),
  );

function RescheduleDialog({ jobId, open, onClose }: DialogProps) {
  const router = useRouter();
  const terms = useTerms(jobId, open);
  const [from, setFrom] = React.useState(today);
  const [days, setDays] = React.useState<Day[] | null>(null);
  const [day, setDay] = React.useState<string | null>(null);
  const [slot, setSlot] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  React.useEffect(() => {
    if (!open) return;
    setDays(null);
    void rescheduleOptionsAction(jobId, from).then((r) => {
      if (!r.ok) return setError(r.error);
      setDays(r.days);
      setDay(r.days.find((d) => d.windows.length)?.date ?? null);
    });
  }, [jobId, from, open]);

  const confirm = () =>
    start(async () => {
      if (!slot || !terms) return;
      const r = await rescheduleAction(jobId, slot, terms.feeCents);
      if (!r.ok) return setError(r.error);
      toast.success("Your visit has been rescheduled.");
      onClose();
      router.refresh();
    });
  const windows = days?.find((d) => d.date === day)?.windows ?? [];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Reschedule this visit</DialogTitle>
          <DialogDescription>Pick a new day and 2-hour arrival window.</DialogDescription>
        </DialogHeader>
        <FeeNotice terms={terms} />
        {terms?.allowed && (
          <>
            <div className="flex items-center justify-between gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={from <= today()}
                onClick={() => setFrom(shift(from, -7) < today() ? today() : shift(from, -7))}
              >
                Previous week
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setFrom(shift(from, 7))}>
                Next week
              </Button>
            </div>
            <div role="group" aria-label="Day" className="grid grid-cols-4 gap-2 sm:grid-cols-7">
              {(days ?? []).map((d) => (
                <button
                  key={d.date}
                  type="button"
                  aria-pressed={day === d.date}
                  disabled={!d.windows.length}
                  onClick={() => {
                    setDay(d.date);
                    setSlot(null);
                  }}
                  className={cn(
                    "flex min-h-16 cursor-pointer flex-col items-center justify-center rounded-option border text-sm disabled:cursor-not-allowed disabled:opacity-50",
                    day === d.date ? "border-2 border-green bg-green-tint" : "border-line-strong",
                  )}
                >
                  <span className="font-semibold text-ink">{dayLabel(d.date)}</span>
                  <span className="text-xs text-ink-muted">
                    {d.windows.length ? `${d.windows.length} times` : "Full"}
                  </span>
                </button>
              ))}
              {!days && <p className="col-span-full text-ink-2">Loading times…</p>}
            </div>
            <div role="group" aria-label="Arrival window" className="grid gap-2 sm:grid-cols-3">
              {windows.map((w) => (
                <button
                  key={w.start}
                  type="button"
                  aria-pressed={slot === w.start}
                  onClick={() => setSlot(w.start)}
                  className={cn(
                    "min-h-11 cursor-pointer rounded-option border px-3 font-semibold text-ink",
                    slot === w.start ? "border-2 border-green bg-green-tint" : "border-line-strong",
                  )}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="font-medium text-coral">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Keep my time
          </Button>
          <Button onClick={confirm} disabled={!slot || !terms?.allowed || pending}>
            {pending
              ? "Saving…"
              : terms?.feeCents
                ? `Reschedule · ${formatCents(terms.feeCents)} fee`
                : "Confirm new time"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CancelDialog({ jobId, kind, open, onClose }: DialogProps & { kind: "skip" | "cancel" }) {
  const router = useRouter();
  const terms = useTerms(jobId, open);
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const confirm = () =>
    start(async () => {
      if (!terms) return;
      const r = await cancelAction(jobId, kind, terms.feeCents, reason);
      if (!r.ok) return setError(r.error);
      toast.success(
        kind === "skip"
          ? "This visit is skipped. Your plan carries on."
          : "Your booking is cancelled.",
      );
      onClose();
      router.refresh();
    });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{kind === "skip" ? "Skip this visit?" : "Cancel this booking?"}</DialogTitle>
          <DialogDescription>
            {kind === "skip"
              ? "Only this visit is skipped — the rest of your plan stays as it is."
              : "The visit will be cancelled."}
          </DialogDescription>
        </DialogHeader>
        <FeeNotice terms={terms} />
        <label className="flex flex-col gap-2 text-sm font-semibold text-ink">
          Reason (optional)
          <Textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
          />
        </label>
        {error && (
          <p role="alert" className="font-medium text-coral">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
          <Button variant="destructive" onClick={confirm} disabled={!terms?.allowed || pending}>
            {pending
              ? "Saving…"
              : `${kind === "skip" ? "Skip visit" : "Cancel booking"}${terms?.feeCents ? ` · ${formatCents(terms.feeCents)} fee` : ""}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NotesDialog({ jobId, notes, open, onClose }: DialogProps & { notes: string | null }) {
  const router = useRouter();
  const [value, setValue] = React.useState(notes ?? "");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const save = () =>
    start(async () => {
      const r = await notesAction(jobId, value);
      if (!r.ok) return setError(r.error);
      toast.success("Notes saved for your team.");
      onClose();
      router.refresh();
    });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Notes for your team</DialogTitle>
          <DialogDescription>
            Priorities, rooms to skip, parking — your team sees this on the day.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          aria-label="Notes for your team"
          rows={5}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={1000}
        />
        {error && (
          <p role="alert" className="font-medium text-coral">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={pending}>
            {pending ? "Saving…" : "Save notes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
