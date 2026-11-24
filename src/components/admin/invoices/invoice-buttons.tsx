"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  applyCreditAction,
  chargeAgainAction,
  finaliseInvoiceAction,
  giftCardAction,
  promoCodeAction,
  sendInvoiceAction,
  syncNowAction,
} from "@/server/actions/billing";

import { nativeSelectClass as sel } from "../leads/native-select";

type Result = { ok: true; message?: string } | { ok: false; error: string };

/** One-click action: pending state, toast, refresh. */
export function ActionButton({
  action,
  label,
  pendingLabel,
  variant = "secondary",
}: {
  action: () => Promise<Result>;
  label: string;
  pendingLabel?: string;
  variant?: "primary" | "secondary" | "ghost";
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      size="sm"
      variant={variant}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await action();
          if (!r.ok) return void toast.error(r.error);
          toast.success(r.message ?? "Done");
          router.refresh();
        })
      }
    >
      {pending ? (pendingLabel ?? "Working…") : label}
    </Button>
  );
}

export const ChargeAgainButton = ({ invoiceId }: { invoiceId: string }) => (
  <ActionButton
    variant="primary"
    label="Charge card again"
    pendingLabel="Charging…"
    action={() => chargeAgainAction(invoiceId)}
  />
);
export const SendInvoiceButton = ({ invoiceId }: { invoiceId: string }) => (
  <ActionButton
    label="Email invoice"
    pendingLabel="Sending…"
    action={() => sendInvoiceAction(invoiceId)}
  />
);
export const FinaliseButton = ({ invoiceId }: { invoiceId: string }) => (
  <ActionButton
    variant="primary"
    label="Finalise and send"
    pendingLabel="Finalising…"
    action={() => finaliseInvoiceAction(invoiceId)}
  />
);
export const ApplyCreditButton = ({ invoiceId, label }: { invoiceId: string; label: string }) => (
  <ActionButton label={label} action={() => applyCreditAction(invoiceId)} />
);
export const SyncNowButton = ({ entity, entityId }: { entity: string; entityId: string }) => (
  <ActionButton
    variant="ghost"
    label="Sync now"
    pendingLabel="Syncing…"
    action={() => syncNowAction(entity, entityId)}
  />
);

/** Promo code or gift card against the invoice. */
export function CodeForm({ invoiceId, allowPromo }: { invoiceId: string; allowPromo: boolean }) {
  const router = useRouter();
  const [kind, setKind] = React.useState<"gift" | "promo">("gift");
  const [code, setCode] = React.useState("");
  const [pending, start] = React.useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      aria-label="Apply a gift card or promo code"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await (kind === "gift"
            ? giftCardAction(invoiceId, code)
            : promoCodeAction(invoiceId, code));
          if (!r.ok) return void toast.error(r.error);
          toast.success(kind === "gift" ? "Gift card applied" : "Promo applied");
          setCode("");
          router.refresh();
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Code type
        <select
          className={`${sel} w-36`}
          value={kind}
          onChange={(e) => setKind(e.target.value as "gift")}
        >
          <option value="gift">Gift card</option>
          {allowPromo && <option value="promo">Promo code</option>}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Code
        <input
          className={`${sel} w-40 uppercase`}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          maxLength={40}
          autoComplete="off"
        />
      </label>
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        disabled={pending || code.trim().length < 2}
      >
        Apply
      </Button>
    </form>
  );
}
