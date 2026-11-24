"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { label as statusLabel, TRANSITIONS, type JobStatusValue } from "@/lib/job-status";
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
  overridePriceAction,
  recleanAction,
  transitionAction,
  updateJobAction,
} from "@/server/actions/schedule";

export const sel =
  "min-h-11 w-full rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green";
const NEEDS_REASON = (from: string, to: string) =>
  ["CANCELLED", "NO_ACCESS"].includes(to) ||
  ["CANCELLED>CONFIRMED", "SCHEDULED>CONFIRMED", "EN_ROUTE>SCHEDULED"].includes(`${from}>${to}`);

function useRun() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const run = (
    fn: () => Promise<{ ok: boolean; error?: string }>,
    ok: string,
    after?: () => void,
  ) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error ?? "Couldn't save.");
      toast.success(ok);
      after?.();
      router.refresh();
    });
  return { run, pending };
}

/** Buttons for the allowed next statuses (from the state machine); some ask for a reason. */
export function StatusActions({ jobId, status }: { jobId: string; status: JobStatusValue }) {
  const { run, pending } = useRun();
  const [ask, setAsk] = React.useState<JobStatusValue | null>(null);
  const [reason, setReason] = React.useState("");
  const next = TRANSITIONS[status] ?? [];
  if (!next.length) return <p className="text-sm text-ink-muted">No further status changes.</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {next.map((to) => (
        <Button
          key={to}
          size="sm"
          variant={to === "CANCELLED" || to === "NO_ACCESS" ? "ghost" : "secondary"}
          disabled={pending}
          onClick={() =>
            NEEDS_REASON(status, to)
              ? (setReason(""), setAsk(to))
              : run(() => transitionAction(jobId, to), `Marked ${statusLabel(to).toLowerCase()}`)
          }
        >
          {to === "CONFIRMED" && status === "CANCELLED"
            ? "Reinstate"
            : `Mark ${statusLabel(to).toLowerCase()}`}
        </Button>
      ))}
      <Dialog open={Boolean(ask)} onOpenChange={(o) => !o && setAsk(null)}>
        <DialogContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => transitionAction(jobId, ask!, reason),
                `Marked ${statusLabel(ask!).toLowerCase()}`,
                () => setAsk(null),
              );
            }}
          >
            <DialogHeader>
              <DialogTitle>Mark {ask ? statusLabel(ask).toLowerCase() : ""}</DialogTitle>
              <DialogDescription>
                The reason is shown on the job timeline and in the audit log.
              </DialogDescription>
            </DialogHeader>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Reason
              <input className={sel} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <DialogFooter>
              <Button type="submit" disabled={pending || reason.trim().length < 3}>
                Confirm
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function JobFieldsForm({
  jobId,
  initial,
  templates,
  addOns,
  locked,
}: {
  jobId: string;
  initial: {
    checklistTemplateId: string;
    estimatedMinutes: number;
    teamSize: number;
    instructions: string;
    internalNotes: string;
    addOnIds: string[];
  };
  templates: { id: string; name: string }[];
  addOns: { id: string; name: string; priceCents: number }[];
  locked: boolean;
}) {
  const { run, pending } = useRun();
  const [v, setV] = React.useState(initial);
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateJobAction(jobId, v), "Job updated");
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Checklist template
        <select
          className={sel}
          value={v.checklistTemplateId}
          onChange={(e) => setV({ ...v, checklistTemplateId: e.target.value })}
        >
          <option value="">Service default</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Duration (min)
          <input
            type="number"
            min={15}
            step={15}
            className={sel}
            value={v.estimatedMinutes}
            onChange={(e) => setV({ ...v, estimatedMinutes: Number(e.target.value) })}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Team size
          <input
            type="number"
            min={1}
            max={8}
            className={sel}
            value={v.teamSize}
            onChange={(e) => setV({ ...v, teamSize: Number(e.target.value) })}
          />
        </label>
      </div>
      <fieldset className="sm:col-span-2" disabled={locked}>
        <legend className="mb-1 text-sm font-semibold text-ink-2">
          Add-ons{locked ? " (locked after the visit)" : " (price adjusts automatically)"}
        </legend>
        <div className="flex flex-wrap gap-2">
          {addOns.map((a) => (
            <label
              key={a.id}
              className="flex min-h-11 items-center gap-2 rounded-pill border border-line px-3 text-sm has-[:checked]:border-green has-[:checked]:bg-green-tint"
            >
              <input
                type="checkbox"
                className="size-4 accent-green"
                checked={v.addOnIds.includes(a.id)}
                onChange={(e) =>
                  setV({
                    ...v,
                    addOnIds: e.target.checked
                      ? [...v.addOnIds, a.id]
                      : v.addOnIds.filter((x) => x !== a.id),
                  })
                }
              />
              {a.name} <span className="text-ink-muted">${(a.priceCents / 100).toFixed(0)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2 sm:col-span-2">
        Client instructions
        <Textarea
          rows={2}
          value={v.instructions}
          onChange={(e) => setV({ ...v, instructions: e.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2 sm:col-span-2">
        Internal notes (office and team only)
        <Textarea
          rows={2}
          value={v.internalNotes}
          onChange={(e) => setV({ ...v, internalNotes: e.target.value })}
        />
      </label>
      <Button type="submit" size="sm" className="self-start" disabled={pending}>
        Save job details
      </Button>
    </form>
  );
}

export function PriceOverride({ jobId, preTaxCents }: { jobId: string; preTaxCents: number }) {
  const { run, pending } = useRun();
  const [open, setOpen] = React.useState(false);
  const [price, setPrice] = React.useState((preTaxCents / 100).toFixed(2));
  const [reason, setReason] = React.useState("");
  if (!open)
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Override price
      </Button>
    );
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => overridePriceAction(jobId, Math.round(Number(price) * 100), reason),
          "Price overridden",
          () => setOpen(false),
        );
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Price before HST ($)
        <input
          inputMode="decimal"
          className={`${sel} w-32`}
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
      </label>
      <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-semibold text-ink-2">
        Reason (audited)
        <input className={sel} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <Button type="submit" size="sm" disabled={pending || reason.trim().length < 3}>
        Save
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </form>
  );
}

export function RecleanForm({
  jobId,
  tickets,
  defaultDate,
}: {
  jobId: string;
  tickets: { id: string; label: string }[];
  defaultDate: string;
}) {
  const router = useRouter();
  const [v, setV] = React.useState({
    ticketId: tickets[0]?.id ?? "",
    date: defaultDate,
    overrideReason: "",
    billable: false,
  });
  const [needReason, setNeedReason] = React.useState(false);
  const [pending, start] = React.useTransition();
  return (
    <form
      className="grid gap-2 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await recleanAction({
            originalJobId: jobId,
            ...v,
            overrideReason: v.overrideReason || undefined,
          });
          if (!r.ok) {
            if (r.fieldErrors?.overrideReason) setNeedReason(true);
            return void toast.error(r.error);
          }
          toast.success("Re-clean created");
          router.push(`/admin/jobs/${r.jobId}`);
        });
      }}
    >
      {tickets.length > 0 && (
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          From ticket
          <select
            className={sel}
            value={v.ticketId}
            onChange={(e) => setV({ ...v, ticketId: e.target.value })}
          >
            <option value="">No ticket</option>
            {tickets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Date
        <input
          type="date"
          className={sel}
          value={v.date}
          onChange={(e) => setV({ ...v, date: e.target.value })}
        />
      </label>
      {needReason && (
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2 sm:col-span-2">
          Outside the claim window — reason
          <input
            className={sel}
            value={v.overrideReason}
            onChange={(e) => setV({ ...v, overrideReason: e.target.value })}
          />
        </label>
      )}
      <label className="flex min-h-11 items-center gap-2 text-[15px] sm:col-span-2">
        <input
          type="checkbox"
          className="size-5 accent-green"
          checked={v.billable}
          onChange={(e) => setV({ ...v, billable: e.target.checked })}
        />{" "}
        Bill the client (re-cleans are free by default)
      </label>
      <Button type="submit" size="sm" className="self-start" disabled={pending}>
        Create re-clean
      </Button>
    </form>
  );
}
