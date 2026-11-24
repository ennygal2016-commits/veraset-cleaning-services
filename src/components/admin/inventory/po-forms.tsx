"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { formatCents } from "@/lib/money";
import { Button } from "@/components/ui/button";
import {
  cancelPurchaseOrderAction,
  receivePurchaseOrderAction,
  savePurchaseOrderAction,
  sendPurchaseOrderAction,
} from "@/server/actions/inventory";

import { nativeSelectClass as sel } from "../leads/native-select";

type Item = { id: string; name: string; unitCostCents: number; supplierId: string | null };
type Suggest = { id: string; suggested: number; supplierId: string | null };
type Line = { key: string; itemId: string; quantity: string; unitCost: string };
const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
const k = () => Math.random().toString(36).slice(2, 9);

/** New purchase order: supplier, lines (pre-filled with that supplier's low-stock items), expected date. */
export function PurchaseOrderForm({
  suppliers,
  items,
  suggestions,
}: {
  suppliers: { id: string; name: string }[];
  items: Item[];
  suggestions: Suggest[];
}) {
  const router = useRouter();
  const [supplierId, setSupplierId] = React.useState("");
  const [lines, setLines] = React.useState<Line[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const prefill = (sid: string) => {
    setSupplierId(sid);
    setLines(
      suggestions
        .filter((s) => s.supplierId === sid)
        .map((s) => ({
          key: k(),
          itemId: s.id,
          quantity: String(s.suggested),
          unitCost: (items.find((i) => i.id === s.id)!.unitCostCents / 100).toFixed(2),
        })),
    );
  };
  const total = lines.reduce(
    (s, l) => s + Math.round(Number(l.quantity) * Number(l.unitCost) * 100 || 0),
    0,
  );
  const set = (key: string, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  return (
    <form
      aria-label="New purchase order"
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const r = await savePurchaseOrderAction({
            supplierId,
            expectedOn: String(fd.get("expectedOn") ?? ""),
            notes: String(fd.get("notes") ?? ""),
            lines: lines.map((l) => ({
              itemId: l.itemId,
              quantity: l.quantity,
              unitCost: l.unitCost,
            })),
          });
          if (!r.ok) return setError(r.error);
          toast.success(r.message ?? "Saved");
          router.push(`/admin/inventory/purchase-orders/${r.id}`);
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={field}>
          Supplier
          <select
            required
            className={sel}
            value={supplierId}
            onChange={(e) => prefill(e.target.value)}
          >
            <option value="">Choose…</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          Needed by
          <input type="date" name="expectedOn" className={sel} />
        </label>
      </div>
      {supplierId && lines.length === 0 && (
        <p className="text-sm text-ink-2">Nothing from this supplier is low. Add lines below.</p>
      )}
      <ul className="flex flex-col gap-2" aria-label="Order lines">
        {lines.map((l, i) => (
          <li
            key={l.key}
            className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_auto]"
          >
            <label className={field}>
              Item {i + 1}
              <select
                className={sel}
                value={l.itemId}
                onChange={(e) =>
                  set(l.key, {
                    itemId: e.target.value,
                    unitCost: (
                      (items.find((x) => x.id === e.target.value)?.unitCostCents ?? 0) / 100
                    ).toFixed(2),
                  })
                }
              >
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={field}>
              Qty
              <input
                type="number"
                min={1}
                required
                className={sel}
                value={l.quantity}
                onChange={(e) => set(l.key, { quantity: e.target.value })}
              />
            </label>
            <label className={field}>
              Unit cost
              <input
                inputMode="decimal"
                required
                className={sel}
                value={l.unitCost}
                onChange={(e) => set(l.key, { unitCost: e.target.value })}
              />
            </label>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`Remove line ${i + 1}`}
              onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
            >
              <Trash2 aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="w-fit"
        disabled={!items.length}
        onClick={() =>
          setLines((ls) => [
            ...ls,
            {
              key: k(),
              itemId: items[0]!.id,
              quantity: "1",
              unitCost: (items[0]!.unitCostCents / 100).toFixed(2),
            },
          ])
        }
      >
        <Plus aria-hidden /> Add line
      </Button>
      <label className={field}>
        Notes for the supplier
        <textarea name="notes" rows={2} maxLength={1000} className={`${sel} py-2`} />
      </label>
      <p className="font-semibold">Total before tax: {formatCents(total)}</p>
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" className="w-fit" disabled={pending || !supplierId || !lines.length}>
        {pending ? "Saving…" : "Save draft"}
      </Button>
    </form>
  );
}

/** Draft → send / cancel; sent → receive what arrived into a location. */
export function PurchaseOrderActions({
  id,
  status,
  lines,
  locations,
}: {
  id: string;
  status: string;
  lines: { id: string; name: string; quantity: number; receivedQuantity: number }[];
  locations: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error ?? "Failed");
      toast.success(r.message ?? "Done");
      router.refresh();
    });
  if (status === "DRAFT") {
    return (
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending} onClick={() => run(() => sendPurchaseOrderAction(id))}>
          Send to supplier
        </Button>
        <Button
          variant="ghost"
          className="text-coral"
          disabled={pending}
          onClick={() => run(() => cancelPurchaseOrderAction(id))}
        >
          Cancel order
        </Button>
      </div>
    );
  }
  if (status !== "SENT" && status !== "PARTIALLY_RECEIVED") return null;
  return (
    <form
      aria-label="Receive delivery"
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const r = await receivePurchaseOrderAction({
            id,
            locationId: String(fd.get("locationId") ?? ""),
            received: Object.fromEntries(
              lines.map((l) => [l.id, Number(fd.get(`r-${l.id}`) || 0)]),
            ),
          });
          if (!r.ok) return setError(r.error);
          setError(null);
          toast.success(r.message ?? "Received");
          router.refresh();
        });
      }}
    >
      <h3 className="font-display text-base font-bold text-ink">Receive delivery</h3>
      <label className={field}>
        Into
        <select name="locationId" required className={sel}>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      {lines.map((l) => (
        <label key={l.id} className={field}>
          {l.name} · {l.receivedQuantity}/{l.quantity} received
          <input
            name={`r-${l.id}`}
            type="number"
            min={0}
            defaultValue={Math.max(0, l.quantity - l.receivedQuantity)}
            className={sel}
          />
        </label>
      ))}
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Receive into stock"}
        </Button>
        {status === "SENT" && (
          <Button
            type="button"
            variant="ghost"
            className="text-coral"
            disabled={pending}
            onClick={() => run(() => cancelPurchaseOrderAction(id))}
          >
            Cancel order
          </Button>
        )}
      </div>
    </form>
  );
}
