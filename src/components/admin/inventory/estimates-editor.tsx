"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { estimateCostCents, fromMilli, toMilli } from "@/lib/inventory";
import { formatCents } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { saveEstimatesAction } from "@/server/actions/inventory";

import { nativeSelectClass as sel } from "../leads/native-select";

type Item = { id: string; name: string; unit: string; unitCostCents: number };

/** How much of each supply one visit of a service uses (decimals of a unit), with the cost it implies. */
export function EstimatesEditor({
  services,
  items,
  estimates,
}: {
  services: { id: string; name: string }[];
  items: Item[];
  estimates: { serviceId: string; itemId: string; milliUnits: number }[];
}) {
  const router = useRouter();
  const [serviceId, setServiceId] = React.useState(services[0]?.id ?? "");
  const initial = React.useCallback(
    (sid: string) =>
      Object.fromEntries(
        estimates
          .filter((e) => e.serviceId === sid)
          .map((e) => [e.itemId, fromMilli(e.milliUnits)]),
      ) as Record<string, string>,
    [estimates],
  );
  const [values, setValues] = React.useState<Record<string, string>>(() => initial(serviceId));
  const [pending, start] = React.useTransition();
  const cost = estimateCostCents(
    items.flatMap((i) =>
      values[i.id] && !Number.isNaN(toMilli(values[i.id]!))
        ? [{ milliUnits: toMilli(values[i.id]!), unitCostCents: i.unitCostCents }]
        : [],
    ),
  );
  return (
    <form
      aria-label="Usage estimates per service"
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const lines = items.flatMap((i) =>
          values[i.id] ? [{ itemId: i.id, milliUnits: toMilli(values[i.id]!) }] : [],
        );
        if (lines.some((l) => Number.isNaN(l.milliUnits)))
          return void toast.error("Use numbers like 0.25");
        start(async () => {
          const r = await saveEstimatesAction({ serviceId, lines });
          if (!r.ok) return void toast.error(r.error);
          toast.success(r.message ?? "Saved");
          router.refresh();
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Service
        <select
          className={sel}
          value={serviceId}
          onChange={(e) => {
            setServiceId(e.target.value);
            setValues(initial(e.target.value));
          }}
        >
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto pr-1">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-2">
            <label htmlFor={`est-${i.id}`} className="min-w-0 flex-1 text-[15px]">
              {i.name}{" "}
              <span className="text-xs text-ink-muted">
                per {i.unit}, {formatCents(i.unitCostCents)}
              </span>
            </label>
            <input
              id={`est-${i.id}`}
              inputMode="decimal"
              placeholder="0"
              value={values[i.id] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [i.id]: e.target.value }))}
              className="min-h-11 w-24 rounded-input border border-line-strong bg-surface px-2 text-right tabular-nums focus-visible:outline-2 focus-visible:outline-green"
            />
          </li>
        ))}
      </ul>
      <p className="font-semibold">Estimated supplies per visit: {formatCents(cost)}</p>
      <Button type="submit" className="w-fit" disabled={pending || !serviceId}>
        {pending ? "Saving…" : "Save estimates"}
      </Button>
    </form>
  );
}
