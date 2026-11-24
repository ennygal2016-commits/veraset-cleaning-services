"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  CircleDollarSign,
  PhoneCall,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { PRIORITY_LABEL, TICKET_PRIORITIES, TICKET_TYPES, TYPE_LABEL } from "@/lib/support";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  bookRecleanAction,
  createIncidentAction,
  logCallAction,
  offerCreditAction,
  updateTicketAction,
} from "@/server/actions/support";

import { nativeSelectClass as sel } from "../leads/native-select";

type Result = { ok: true; message?: string } | { ok: false; error: string };
const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";

function useRun() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const run = (fn: () => Promise<Result>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Saved");
      after?.();
      router.refresh();
    });
  return { pending, run };
}

/** Dialog with a form; closes and refreshes on success, shows the error inline otherwise. */
export function FormDialog({
  trigger,
  title,
  description,
  submitLabel,
  children,
  submit,
}: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  submitLabel: string;
  children: React.ReactNode;
  submit: (fd: FormData) => Promise<Result>;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setError(null);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            start(async () => {
              const r = await submit(fd);
              if (!r.ok) return setError(r.error);
              toast.success(r.message ?? "Done");
              setOpen(false);
              router.refresh();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          {error && (
            <p role="alert" className="font-medium text-coral">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Props = {
  ticket: {
    id: string;
    status: string;
    priority: string;
    type: string;
    assigneeId: string | null;
    jobId: string | null;
    recleanJobId: string | null;
    clientId: string | null;
  };
  team: { id: string; name: string | null }[];
  jobs: { id: string; label: string }[];
  me: string;
  can: { reclean: boolean; credit: boolean; incident: boolean };
  tomorrow: string;
};

/** Ticket header controls: status, priority, type, assignee, linked visit — each saves on change. */
export function TicketFields({
  ticket,
  team,
  jobs,
  me,
}: Pick<Props, "ticket" | "team" | "jobs" | "me">) {
  const { pending, run } = useRun();
  const save = (patch: Record<string, string>) =>
    run(() => updateTicketAction({ ticketId: ticket.id, ...patch } as never));
  return (
    <fieldset disabled={pending} className="grid grid-cols-2 gap-2">
      <legend className="sr-only">Ticket details</legend>
      <label className={field}>
        Status
        <select
          className={sel}
          value={ticket.status}
          onChange={(e) => save({ status: e.target.value })}
        >
          {[
            ["OPEN", "Open"],
            ["PENDING", "Waiting on client"],
            ["IN_PROGRESS", "In progress"],
            ["RESOLVED", "Resolved"],
            ["CLOSED", "Closed"],
          ].map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        Priority
        <select
          className={sel}
          value={ticket.priority}
          onChange={(e) => save({ priority: e.target.value })}
        >
          {TICKET_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        Type
        <select
          className={sel}
          value={ticket.type}
          onChange={(e) => save({ type: e.target.value })}
        >
          {TICKET_TYPES.map((t) => (
            <option key={t} value={t}>
              {TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        Assignee
        <select
          className={sel}
          value={ticket.assigneeId ?? ""}
          onChange={(e) => save({ assigneeId: e.target.value })}
        >
          <option value="">Unassigned</option>
          {team.map((u) => (
            <option key={u.id} value={u.id}>
              {u.id === me ? `${u.name ?? "Me"} (me)` : (u.name ?? "Team member")}
            </option>
          ))}
        </select>
      </label>
      {ticket.clientId && (
        <label className={`${field} col-span-2`}>
          Visit
          <select
            className={sel}
            value={ticket.jobId ?? ""}
            onChange={(e) => save({ jobId: e.target.value })}
          >
            <option value="">Not linked</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </fieldset>
  );
}

/** Action buttons: book re-clean, offer credit, log incident, resolve / reopen. */
export function TicketButtons({
  ticket,
  can,
  tomorrow,
}: Pick<Props, "ticket" | "can" | "tomorrow">) {
  const { pending, run } = useRun();
  const resolved = ticket.status === "RESOLVED" || ticket.status === "CLOSED";
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Ticket actions">
      {can.reclean && !ticket.recleanJobId && (
        <FormDialog
          trigger={
            <Button size="sm" variant="secondary">
              <Sparkles aria-hidden /> Book re-clean
            </Button>
          }
          title="Book a re-clean"
          description={
            ticket.jobId
              ? "A linked, non-billable visit at the same time of day. Assign a team on the schedule afterwards."
              : "Link the ticket to the visit first (Visit field above)."
          }
          submitLabel="Book re-clean"
          submit={(fd) =>
            bookRecleanAction(ticket.id, {
              date: String(fd.get("date")),
              overrideReason: String(fd.get("overrideReason") ?? "") || undefined,
            })
          }
        >
          <label className={field}>
            Date
            <input
              type="date"
              name="date"
              required
              min={tomorrow}
              defaultValue={tomorrow}
              className={sel}
            />
          </label>
          <label className={field}>
            Reason (only if the claim came in after the re-clean window)
            <input name="overrideReason" maxLength={300} className={sel} />
          </label>
        </FormDialog>
      )}
      {can.credit && ticket.clientId && (
        <FormDialog
          trigger={
            <Button size="sm" variant="secondary">
              <CircleDollarSign aria-hidden /> Offer credit
            </Button>
          }
          title="Offer a credit"
          description="Added to the client's account (incl. HST) and used automatically on their next invoice."
          submitLabel="Add credit"
          submit={(fd) =>
            offerCreditAction(
              ticket.id,
              Math.round(Number(String(fd.get("amount")).replace(/[$,\s]/g, "")) * 100),
              String(fd.get("reason") ?? ""),
            )
          }
        >
          <label className={field}>
            Amount (CAD)
            <input
              name="amount"
              inputMode="decimal"
              required
              defaultValue="25.00"
              className={sel}
            />
          </label>
          <label className={field}>
            Reason
            <input
              name="reason"
              required
              minLength={3}
              maxLength={200}
              defaultValue="Goodwill"
              className={sel}
            />
          </label>
        </FormDialog>
      )}
      {can.incident && (
        <FormDialog
          trigger={
            <Button size="sm" variant="secondary">
              <ShieldAlert aria-hidden /> Log incident
            </Button>
          }
          title="Log an incident"
          description="Damage, injury or a lost item. It's linked to this ticket and its visit."
          submitLabel="Log incident"
          submit={(fd) => {
            fd.set("ticketId", ticket.id);
            return createIncidentAction(fd);
          }}
        >
          <IncidentFields />
        </FormDialog>
      )}
      {resolved ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => run(() => updateTicketAction({ ticketId: ticket.id, status: "OPEN" }))}
        >
          <RotateCcw aria-hidden /> Reopen
        </Button>
      ) : (
        <Button
          size="sm"
          disabled={pending}
          onClick={() => run(() => updateTicketAction({ ticketId: ticket.id, status: "RESOLVED" }))}
        >
          <CheckCircle2 aria-hidden /> Resolve
        </Button>
      )}
    </div>
  );
}

export function IncidentFields() {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
  return (
    <>
      <label className={field}>
        Type
        <select name="type" className={sel} defaultValue="DAMAGE">
          {[
            ["DAMAGE", "Damage"],
            ["INJURY", "Injury"],
            ["LOST_ITEM", "Lost item"],
            ["LOCKOUT", "Lockout"],
            ["THEFT_ALLEGATION", "Theft allegation"],
            ["OTHER", "Other"],
          ].map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        What happened
        <textarea name="description" required minLength={5} rows={3} className={`${sel} py-2`} />
      </label>
      <label className={field}>
        Date
        <input
          type="date"
          name="occurredOn"
          required
          defaultValue={today}
          max={today}
          className={sel}
        />
      </label>
      <label className={field}>
        Estimated cost (CAD, optional)
        <input name="estimatedCost" inputMode="decimal" className={sel} />
      </label>
      <label className={field}>
        Photos (up to 8)
        <input
          type="file"
          name="photos"
          accept="image/jpeg,image/png,image/webp,image/heic"
          multiple
          className="min-h-11 text-[15px]"
        />
      </label>
    </>
  );
}

/** Log a phone call: on this ticket, or (without ticketId) as a new phone ticket. */
export function LogCallDialog({
  ticketId,
  label = "Log call",
}: {
  ticketId?: string;
  label?: string;
}) {
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant={ticketId ? "ghost" : "secondary"}>
          <PhoneCall aria-hidden /> {label}
        </Button>
      }
      title={ticketId ? "Log a call on this ticket" : "Log a phone call"}
      description={
        ticketId
          ? "Adds a call note the client can see in their portal thread."
          : "Creates a ticket for the call; the caller is matched to a client by phone."
      }
      submitLabel="Save call"
      submit={(fd) =>
        logCallAction({
          ticketId: ticketId ?? "",
          phone: String(fd.get("phone") ?? ""),
          name: String(fd.get("name") ?? ""),
          subject: String(fd.get("subject") ?? ""),
          type: (String(fd.get("type") ?? "") || "GENERAL") as "GENERAL",
          notes: String(fd.get("notes") ?? ""),
        })
      }
    >
      {!ticketId && (
        <>
          <label className={field}>
            Caller phone
            <input name="phone" type="tel" autoComplete="off" className={sel} />
          </label>
          <label className={field}>
            Caller name
            <input name="name" maxLength={120} className={sel} />
          </label>
          <label className={field}>
            Subject
            <input name="subject" maxLength={160} className={sel} />
          </label>
          <label className={field}>
            Type
            <select name="type" className={sel} defaultValue="GENERAL">
              {TICKET_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label className={field}>
        Notes
        <textarea name="notes" required minLength={3} rows={4} className={`${sel} py-2`} />
      </label>
    </FormDialog>
  );
}
