"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import { formatCents } from "@/lib/money";
import { lineTotal } from "@/lib/quote-math";
import { Button } from "@/components/ui/button";
import type { QuoteCatalog } from "@/server/services/crm/quotes";

import { nativeSelectClass as sel } from "../leads/native-select";

export type EditorLine = {
  key: string;
  serviceId: string | null;
  addOnId: string | null;
  room: string;
  description: string;
  quantity: number;
  unitPrice: string;
  isOptional: boolean;
};

export const toCents = (v: string) =>
  Math.round((Number.parseFloat(v.replace(/[$,\s]/g, "")) || 0) * 100);
let seq = 0;
export const newKey = () => `l${Date.now()}-${seq++}`;

/** Line items: from services (engine price suggested for residential leads), add-ons or custom. */
export function QuoteLines({
  lines,
  onChange,
  catalog,
  readOnly,
}: {
  lines: EditorLine[];
  onChange: (l: EditorLine[]) => void;
  catalog: QuoteCatalog;
  readOnly: boolean;
}) {
  const update = (key: string, patch: Partial<EditorLine>) =>
    onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...lines];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x!);
    onChange(next);
  };
  const add = (kind: string) => {
    const [type, id] = kind.split(":");
    const base: EditorLine = {
      key: newKey(),
      serviceId: null,
      addOnId: null,
      room: "",
      description: "",
      quantity: 1,
      unitPrice: "",
      isOptional: false,
    };
    if (type === "service") {
      const s = catalog.services.find((x) => x.id === id)!;
      onChange([
        ...lines,
        {
          ...base,
          serviceId: s.id,
          description: s.name,
          unitPrice: s.suggestedCents ? (s.suggestedCents / 100).toFixed(2) : "",
        },
      ]);
    } else if (type === "addon") {
      const a = catalog.addOns.find((x) => x.id === id)!;
      onChange([
        ...lines,
        { ...base, addOnId: a.id, description: a.name, unitPrice: (a.priceCents / 100).toFixed(2) },
      ]);
    } else onChange([...lines, base]);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <caption className="sr-only">Quote line items</caption>
          <thead className="text-xs tracking-[0.06em] text-ink-muted uppercase">
            <tr>
              <th scope="col" className="py-2 pr-2">
                Item
              </th>
              <th scope="col" className="w-28 px-2">
                Room / area
              </th>
              <th scope="col" className="w-20 px-2">
                Qty
              </th>
              <th scope="col" className="w-28 px-2">
                Unit $
              </th>
              <th scope="col" className="w-24 px-2 text-right">
                Amount
              </th>
              <th scope="col" className="w-20 px-2 text-center">
                Optional
              </th>
              {!readOnly && (
                <th scope="col" className="w-28 px-2">
                  <span className="sr-only">Reorder or remove</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {lines.map((l, i) => (
              <tr key={l.key} data-line={i}>
                <td className="py-2 pr-2">
                  <label className="sr-only" htmlFor={`desc-${l.key}`}>
                    Line {i + 1} description
                  </label>
                  <input
                    id={`desc-${l.key}`}
                    className={sel}
                    value={l.description}
                    readOnly={readOnly}
                    onChange={(e) => update(l.key, { description: e.target.value })}
                  />
                  {(l.serviceId || l.addOnId) && (
                    <span className="text-xs text-ink-muted">
                      {l.serviceId ? "Service" : "Add-on"}
                    </span>
                  )}
                </td>
                <td className="px-2">
                  <label className="sr-only" htmlFor={`room-${l.key}`}>
                    Line {i + 1} room
                  </label>
                  <input
                    id={`room-${l.key}`}
                    className={sel}
                    value={l.room}
                    readOnly={readOnly}
                    onChange={(e) => update(l.key, { room: e.target.value })}
                  />
                </td>
                <td className="px-2">
                  <label className="sr-only" htmlFor={`qty-${l.key}`}>
                    Line {i + 1} quantity
                  </label>
                  <input
                    id={`qty-${l.key}`}
                    className={sel}
                    type="number"
                    min={1}
                    value={l.quantity}
                    readOnly={readOnly}
                    onChange={(e) =>
                      update(l.key, { quantity: Math.max(1, Number(e.target.value) || 1) })
                    }
                  />
                </td>
                <td className="px-2">
                  <label className="sr-only" htmlFor={`price-${l.key}`}>
                    Line {i + 1} unit price in dollars
                  </label>
                  <input
                    id={`price-${l.key}`}
                    className={sel}
                    inputMode="decimal"
                    value={l.unitPrice}
                    readOnly={readOnly}
                    onChange={(e) => update(l.key, { unitPrice: e.target.value })}
                  />
                </td>
                <td className="px-2 text-right tabular-nums">
                  {formatCents(
                    lineTotal({ quantity: l.quantity, unitPriceCents: toCents(l.unitPrice) }),
                  )}
                </td>
                <td className="px-2 text-center">
                  <input
                    type="checkbox"
                    aria-label={`Line ${i + 1} is optional`}
                    className="size-5 accent-green"
                    checked={l.isOptional}
                    disabled={readOnly}
                    onChange={(e) => update(l.key, { isOptional: e.target.checked })}
                  />
                </td>
                {!readOnly && (
                  <td className="px-2">
                    <div className="flex">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move line ${i + 1} up`}
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowUp />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move line ${i + 1} down`}
                        disabled={i === lines.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove line ${i + 1}`}
                        onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <label className="flex max-w-md flex-col gap-1 text-sm font-semibold text-ink-2">
          <span className="inline-flex items-center gap-1">
            <Plus aria-hidden className="size-4" /> Add a line
          </span>
          <select className={sel} value="" onChange={(e) => e.target.value && add(e.target.value)}>
            <option value="">Choose a service, add-on or custom line…</option>
            <option value="custom">Custom line</option>
            <optgroup label="Services">
              {catalog.services.map((s) => (
                <option key={s.id} value={`service:${s.id}`}>
                  {s.name}
                  {s.suggestedCents ? ` — ${formatCents(s.suggestedCents)} (engine)` : ""}
                </option>
              ))}
            </optgroup>
            <optgroup label="Add-ons">
              {catalog.addOns.map((a) => (
                <option key={a.id} value={`addon:${a.id}`}>
                  {a.name} — {formatCents(a.priceCents)}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
      )}
    </div>
  );
}
