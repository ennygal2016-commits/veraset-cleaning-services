"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Download, FileCheck2, Pencil, Plus, Unlock } from "lucide-react";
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
  addAdjustmentAction,
  approveEntriesAction,
  approvePeriodAction,
  decideEditAction,
  exportPeriodAction,
  reopenPeriodAction,
  requestEditAction,
} from "@/server/actions/staff";

const sel =
  "min-h-11 w-full rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green";

function useRun() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const run = (
    fn: () => Promise<{ ok: boolean; error?: string }>,
    ok: (r: never) => string,
    after?: () => void,
  ) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error ?? "Couldn't save.");
      toast.success(ok(r as never));
      after?.();
      router.refresh();
    });
  return { run, pending };
}

export function ApproveEntries({
  periodId,
  staffId,
  label,
}: {
  periodId: string;
  staffId?: string;
  label?: string;
}) {
  const { run, pending } = useRun();
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={pending}
      onClick={() =>
        run(
          () => approveEntriesAction(periodId, staffId ?? null),
          (r: { approved: number; skipped: number }) =>
            `${r.approved} entr${r.approved === 1 ? "y" : "ies"} approved${r.skipped ? ` · ${r.skipped} need attention first` : ""}`,
        )
      }
    >
      <Check aria-hidden /> {label ?? "Approve entries"}
    </Button>
  );
}

export function PeriodActions({
  periodId,
  status,
  canExport,
}: {
  periodId: string;
  status: string;
  canExport: boolean;
}) {
  const { run, pending } = useRun();
  const [reason, setReason] = React.useState("");
  const [reopen, setReopen] = React.useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      {status === "OPEN" && <ApproveEntries periodId={periodId} label="Approve all entries" />}
      {status === "OPEN" && (
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            run(
              () => approvePeriodAction(periodId),
              () => "Pay period approved",
            )
          }
        >
          <FileCheck2 aria-hidden /> Approve pay period
        </Button>
      )}
      {canExport && (status === "APPROVED" || status === "EXPORTED") && (
        <>
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              run(
                () => exportPeriodAction(periodId, "generic"),
                () => (status === "APPROVED" ? "Exported — pay period locked" : "Exported again"),
              )
            }
          >
            <Download aria-hidden /> Export CSV
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              run(
                () => exportPeriodAction(periodId, "wagepoint"),
                () =>
                  status === "APPROVED"
                    ? "Wagepoint file ready — pay period locked"
                    : "Wagepoint file ready",
              )
            }
          >
            <Download aria-hidden /> Export for Wagepoint
          </Button>
        </>
      )}
      {canExport && status === "APPROVED" && (
        <Button size="sm" variant="ghost" onClick={() => setReopen(true)}>
          <Unlock aria-hidden /> Reopen
        </Button>
      )}
      <Dialog open={reopen} onOpenChange={setReopen}>
        <DialogContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => reopenPeriodAction(periodId, reason),
                () => "Pay period reopened",
                () => setReopen(false),
              );
            }}
          >
            <DialogHeader>
              <DialogTitle>Reopen pay period</DialogTitle>
              <DialogDescription>
                Timesheets become editable again. Recorded in the audit log.
              </DialogDescription>
            </DialogHeader>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Reason
              <input className={sel} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <DialogFooter>
              <Button type="submit" disabled={pending || reason.trim().length < 3}>
                Reopen
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const local = (iso: string | null) => {
  if (!iso) return "";
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};
/** datetime-local (Toronto) → ISO. Uses the zone offset of that moment. */
function toIso(value: string) {
  const guess = new Date(`${value}:00Z`);
  const tz = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      day: "2-digit",
    })
      .formatToParts(guess)
      .map((x) => [x.type, x.value]),
  );
  const shownMin =
    Number(tz.hour) * 60 + Number(tz.minute) + (Number(tz.day) - guess.getUTCDate()) * 1440;
  const offset = guess.getUTCHours() * 60 + guess.getUTCMinutes() - shownMin;
  return new Date(guess.getTime() + offset * 60_000).toISOString();
}

export function EditEntry({
  entry,
}: {
  entry: { id: string; clockInAt: string; clockOutAt: string | null; breakMinutes: number };
}) {
  const { run, pending } = useRun();
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState({
    in: local(entry.clockInAt),
    out: local(entry.clockOutAt),
    breakMinutes: entry.breakMinutes,
    reason: "",
  });
  return (
    <>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Request a correction"
        onClick={() => setOpen(true)}
      >
        <Pencil />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () =>
                  requestEditAction(entry.id, {
                    clockInAt: toIso(v.in),
                    clockOutAt: toIso(v.out),
                    breakMinutes: v.breakMinutes,
                    reason: v.reason,
                  }),
                () => "Correction requested — needs a second approval",
                () => setOpen(false),
              );
            }}
          >
            <DialogHeader>
              <DialogTitle>Correct time entry</DialogTitle>
              <DialogDescription>
                Someone other than you must approve the change before it counts.
              </DialogDescription>
            </DialogHeader>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Check-in
              <input
                type="datetime-local"
                className={sel}
                value={v.in}
                onChange={(e) => setV({ ...v, in: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Check-out
              <input
                type="datetime-local"
                className={sel}
                value={v.out}
                onChange={(e) => setV({ ...v, out: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Unpaid break (min)
              <input
                type="number"
                min={0}
                max={240}
                className={sel}
                value={v.breakMinutes}
                onChange={(e) => setV({ ...v, breakMinutes: Number(e.target.value) })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Reason
              <input
                className={sel}
                value={v.reason}
                onChange={(e) => setV({ ...v, reason: e.target.value })}
                placeholder="e.g. Forgot to check out; confirmed with team lead"
              />
            </label>
            <DialogFooter>
              <Button type="submit" disabled={pending || v.reason.trim().length < 5 || !v.out}>
                Request correction
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EditDecision({ entryId }: { entryId: string }) {
  const { run, pending } = useRun();
  return (
    <span className="inline-flex gap-1">
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          run(
            () => decideEditAction(entryId, true),
            () => "Correction approved",
          )
        }
      >
        Approve edit
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(
            () => decideEditAction(entryId, false),
            () => "Correction rejected",
          )
        }
      >
        Reject
      </Button>
    </span>
  );
}

export function AdjustmentForm({
  periodId,
  staff,
}: {
  periodId: string;
  staff: { id: string; name: string }[];
}) {
  const { run, pending } = useRun();
  const [v, setV] = React.useState({
    staffId: staff[0]?.id ?? "",
    kind: "BONUS" as "BONUS" | "REIMBURSEMENT" | "DEDUCTION",
    amount: "",
    note: "",
  });
  return (
    <form
      className="grid gap-2 sm:grid-cols-[1fr_160px_120px_1fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addAdjustmentAction(periodId, { ...v, amount: Number(v.amount) }),
          () => "Adjustment added",
          () => setV({ ...v, amount: "", note: "" }),
        );
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Staff
        <select
          className={sel}
          value={v.staffId}
          onChange={(e) => setV({ ...v, staffId: e.target.value })}
        >
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Type
        <select
          className={sel}
          value={v.kind}
          onChange={(e) => setV({ ...v, kind: e.target.value as "BONUS" })}
        >
          <option value="BONUS">Bonus</option>
          <option value="REIMBURSEMENT">Reimbursement</option>
          <option value="DEDUCTION">Deduction</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Amount ($)
        <input
          inputMode="decimal"
          className={sel}
          value={v.amount}
          onChange={(e) => setV({ ...v, amount: e.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Note
        <input
          className={sel}
          value={v.note}
          onChange={(e) => setV({ ...v, note: e.target.value })}
        />
      </label>
      <Button
        type="submit"
        size="sm"
        className="self-end"
        disabled={pending || !v.amount || v.note.trim().length < 2}
      >
        <Plus aria-hidden /> Add
      </Button>
    </form>
  );
}
