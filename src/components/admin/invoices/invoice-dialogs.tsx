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
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  creditNoteAction,
  recordPaymentAction,
  refundAction,
  voidInvoiceAction,
} from "@/server/actions/billing";

import { nativeSelectClass as sel } from "../leads/native-select";

type Result = { ok: true; message?: string } | { ok: false; error: string };
const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
/** "$12.50" / "12.5" → 1250 (NaN when unreadable). */
const toCents = (v: string) => {
  const n = Number(v.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
const money = (cents: number) => (cents / 100).toFixed(2);

/** Dialog with a form: runs `submit`, toasts, closes and refreshes on success. */
function ActionDialog({
  trigger,
  title,
  description,
  submitLabel,
  destructive,
  children,
  submit,
}: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  submitLabel: string;
  destructive?: boolean;
  children: React.ReactNode;
  submit: (form: FormData) => Promise<Result>;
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
      <DialogContent className="sm:max-w-md">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            start(async () => {
              const r = await submit(data);
              if (!r.ok) return setError(r.error);
              toast.success(r.message ?? `${title}: done`);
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
            <Button
              type="submit"
              variant={destructive ? "destructive" : "primary"}
              disabled={pending}
            >
              {pending ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RecordPaymentDialog({
  invoiceId,
  balanceCents,
  today,
}: {
  invoiceId: string;
  balanceCents: number;
  today: string;
}) {
  return (
    <ActionDialog
      trigger={
        <Button size="sm" variant="secondary">
          Mark paid (e-Transfer / cheque)
        </Button>
      }
      title="Record a payment"
      description="For e-Transfers, cheques and cash. Enter less than the balance for a partial payment."
      submitLabel="Record payment"
      submit={(f) =>
        recordPaymentAction({
          invoiceId,
          method: String(f.get("method")) as "INTERAC",
          amountCents: toCents(String(f.get("amount"))),
          reference: String(f.get("reference") ?? ""),
          receivedOn: String(f.get("receivedOn")) || undefined,
        })
      }
    >
      <label className={field}>
        Method
        <select name="method" className={sel} defaultValue="INTERAC">
          <option value="INTERAC">Interac e-Transfer</option>
          <option value="CHEQUE">Cheque</option>
          <option value="CASH">Cash</option>
        </select>
      </label>
      <label className={field}>
        Amount (CAD)
        <input
          name="amount"
          inputMode="decimal"
          required
          className={sel}
          defaultValue={money(balanceCents)}
        />
      </label>
      <label className={field}>
        Reference (e-Transfer ref. or cheque number)
        <input name="reference" className={sel} maxLength={120} autoComplete="off" />
      </label>
      <label className={field}>
        Received on
        <input name="receivedOn" type="date" className={sel} defaultValue={today} max={today} />
      </label>
    </ActionDialog>
  );
}

export function RefundDialog({
  paymentId,
  refundableCents,
  label,
}: {
  paymentId: string;
  refundableCents: number;
  label: string;
}) {
  return (
    <ActionDialog
      trigger={
        <Button size="sm" variant="ghost">
          Refund
        </Button>
      }
      title={`Refund ${label}`}
      description="Card payments are refunded through Stripe; e-Transfer, cheque and cash refunds are recorded (send the money yourself)."
      submitLabel="Refund"
      destructive
      submit={(f) =>
        refundAction({
          paymentId,
          amountCents: toCents(String(f.get("amount"))),
          reason: String(f.get("reason") ?? ""),
          creditNote: f.get("creditNote") === "on",
        })
      }
    >
      <label className={field}>
        Amount (CAD, up to ${money(refundableCents)})
        <input
          name="amount"
          inputMode="decimal"
          required
          className={sel}
          defaultValue={money(refundableCents)}
        />
      </label>
      <label className={field}>
        Reason
        <input name="reason" required minLength={3} maxLength={300} className={sel} />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-[15px] text-ink">
        <input type="checkbox" name="creditNote" defaultChecked className="size-5 accent-green" />{" "}
        Issue a credit note so the invoice stays settled
      </label>
    </ActionDialog>
  );
}

export function CreditNoteDialog({
  clientId,
  invoiceId,
  balanceCents,
}: {
  clientId: string;
  invoiceId: string;
  balanceCents: number;
}) {
  return (
    <ActionDialog
      trigger={
        <Button size="sm" variant="ghost">
          Credit note
        </Button>
      }
      title="Issue a credit note"
      description="Amount includes HST. Apply it to this invoice's balance, or add it to the client's account credit for future invoices."
      submitLabel="Issue credit note"
      submit={(f) =>
        creditNoteAction({
          clientId,
          invoiceId,
          amountCents: toCents(String(f.get("amount"))),
          reason: String(f.get("reason") ?? ""),
          target: String(f.get("target")) as "invoice",
        })
      }
    >
      <label className={field}>
        Amount (CAD, incl. HST)
        <input name="amount" inputMode="decimal" required className={sel} />
      </label>
      <label className={field}>
        Reason
        <input name="reason" required minLength={3} maxLength={300} className={sel} />
      </label>
      <label className={field}>
        Apply to
        <select
          name="target"
          className={sel}
          defaultValue={balanceCents > 0 ? "invoice" : "account"}
        >
          {balanceCents > 0 && (
            <option value="invoice">This invoice (balance ${money(balanceCents)})</option>
          )}
          <option value="account">Account credit</option>
        </select>
      </label>
    </ActionDialog>
  );
}

export function VoidDialog({ invoiceId, number }: { invoiceId: string; number: string }) {
  return (
    <ActionDialog
      trigger={
        <Button size="sm" variant="ghost" className="text-coral">
          Void
        </Button>
      }
      title={`Void ${number}`}
      description="Voided invoices stay on record. Its visits go back to Completed and won't be billed again automatically."
      submitLabel="Void invoice"
      destructive
      submit={(f) => voidInvoiceAction(invoiceId, String(f.get("reason") ?? ""))}
    >
      <label className={field}>
        Reason
        <input name="reason" required minLength={3} maxLength={300} className={sel} />
      </label>
    </ActionDialog>
  );
}
