"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { disconnectQboAction, saveQboMappingAction } from "@/server/actions/billing";

import { nativeSelectClass as sel } from "../leads/native-select";

type Option = { id: string; name: string };
type Mapping = {
  items: Record<string, string>;
  taxCodeId?: string;
  exemptTaxCodeId?: string;
  depositAccountId?: string;
};

/** Services → QuickBooks items, HST → tax code, deposit account. Unmapped services use the default item. */
export function QboMappingForm({
  services,
  options,
  mapping,
  canManage,
}: {
  services: Option[];
  options: { items: Option[]; taxCodes: Option[]; accounts: Option[] };
  mapping: Mapping;
  canManage: boolean;
}) {
  const router = useRouter();
  const [m, setM] = React.useState<Mapping>(mapping);
  const [pending, start] = React.useTransition();
  const setItem = (key: string, v: string) =>
    setM((x) => ({ ...x, items: { ...x.items, [key]: v } }));
  const pick = (
    id: string,
    label: string,
    list: Option[],
    value: string | undefined,
    onChange: (v: string) => void,
    hint?: string,
  ) => (
    <label key={id} className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
      {label}
      <select
        id={id}
        className={sel}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        disabled={!canManage}
      >
        <option value="">{hint ?? "Not mapped"}</option>
        {list.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
  const rows = [
    { id: "default", name: "Default item (anything unmapped)" },
    { id: "fee", name: "Cancellation & lockout fees" },
    { id: "late_fee", name: "Late payment fees" },
    ...services,
  ];
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const items = Object.fromEntries(Object.entries(m.items).filter(([, v]) => v));
          const r = await saveQboMappingAction({
            items,
            taxCodeId: m.taxCodeId || undefined,
            exemptTaxCodeId: m.exemptTaxCodeId || undefined,
            depositAccountId: m.depositAccountId || undefined,
          });
          if (!r.ok) return void toast.error(r.error);
          toast.success("Mapping saved");
          router.refresh();
        });
      }}
    >
      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="mb-2 font-display text-base font-bold text-ink">Tax and deposits</legend>
        {pick("tax", "HST 13% tax code", options.taxCodes, m.taxCodeId, (v) =>
          setM((x) => ({ ...x, taxCodeId: v })),
        )}
        {pick(
          "exempt",
          "No-tax code (late fees)",
          options.taxCodes,
          m.exemptTaxCodeId,
          (v) => setM((x) => ({ ...x, exemptTaxCodeId: v })),
          "Same as HST code",
        )}
        {pick(
          "deposit",
          "Deposit payments to",
          options.accounts,
          m.depositAccountId,
          (v) => setM((x) => ({ ...x, depositAccountId: v })),
          "Undeposited Funds",
        )}
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-display text-base font-bold text-ink">
          Services → QuickBooks items
        </legend>
        {rows.map((r) =>
          pick(
            `item-${r.id}`,
            r.name,
            options.items,
            m.items[r.id],
            (v) => setItem(r.id, v),
            r.id === "default" ? "Choose an item" : "Use the default item",
          ),
        )}
      </fieldset>
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save mapping"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="text-coral"
            disabled={pending}
            onClick={() =>
              start(async () => {
                if (
                  !window.confirm("Disconnect QuickBooks? Nothing will sync until you reconnect.")
                )
                  return;
                const r = await disconnectQboAction();
                if (!r.ok) return void toast.error(r.error);
                toast.success("QuickBooks disconnected");
                router.refresh();
              })
            }
          >
            Disconnect
          </Button>
        </div>
      )}
    </form>
  );
}
