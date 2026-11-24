"use client";

import * as React from "react";
import { ArrowLeftRight } from "lucide-react";

import { FormDialog } from "@/components/admin/support/ticket-actions";
import { Button } from "@/components/ui/button";
import { recordMovementAction } from "@/server/actions/inventory";

import { nativeSelectClass as sel } from "../leads/native-select";

type Opt = { id: string; name: string };
const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
const KINDS = [
  ["receive", "Receive delivery"],
  ["issue", "Issue to a cleaner"],
  ["transfer", "Transfer between locations"],
  ["adjust", "Adjust (count, damage)"],
  ["consume", "Used on a visit"],
] as const;
type Kind = (typeof KINDS)[number][0];

/** One dialog for every stock movement; fields follow the chosen kind. */
export function MovementDialog({
  items,
  locations,
  staff,
  itemId,
  label = "Record movement",
}: {
  items: Opt[];
  locations: Opt[];
  staff: Opt[];
  itemId?: string;
  label?: string;
}) {
  const [kind, setKind] = React.useState<Kind>("receive");
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant={itemId ? "secondary" : "primary"}>
          <ArrowLeftRight aria-hidden /> {label}
        </Button>
      }
      title="Record a stock movement"
      description="Stock can't go below zero at any location. Adjustments need a reason."
      submitLabel="Save"
      submit={(fd) => {
        const s = (k: string) => String(fd.get(k) ?? "");
        const base = {
          itemId: s("itemId"),
          locationId: s("locationId"),
          quantity: s("quantity"),
          note: s("note"),
        };
        const input =
          kind === "issue"
            ? { ...base, kind, staffId: s("staffId") }
            : kind === "transfer"
              ? { ...base, kind, toLocationId: s("toLocationId") }
              : kind === "adjust"
                ? { ...base, kind, writeOff: fd.get("writeOff") === "on" }
                : kind === "consume"
                  ? { ...base, kind, jobNumber: s("jobNumber").replace(/\D/g, "") }
                  : { ...base, kind, unitCost: s("unitCost") };
        return recordMovementAction(input as never);
      }}
    >
      <label className={field}>
        Type
        <select className={sel} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {KINDS.map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        Item
        <select name="itemId" required defaultValue={itemId ?? ""} className={sel}>
          {!itemId && <option value="">Choose…</option>}
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        {kind === "receive" ? "Into" : kind === "adjust" ? "At" : "From"}
        <select name="locationId" required className={sel}>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      {kind === "transfer" && (
        <label className={field}>
          To
          <select name="toLocationId" required className={sel} defaultValue={locations[1]?.id}>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === "issue" && (
        <label className={field}>
          Cleaner (goes into their van when they have one)
          <select name="staffId" required className={sel} defaultValue="">
            <option value="">Choose…</option>
            {staff.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === "consume" && (
        <label className={field}>
          Visit (J-number)
          <input
            name="jobNumber"
            required
            inputMode="numeric"
            placeholder="J-1042"
            className={sel}
          />
        </label>
      )}
      <label className={field}>
        {kind === "adjust" ? "Change (+ or −)" : "Quantity"}
        <input
          name="quantity"
          type="number"
          required
          step={1}
          {...(kind === "adjust" ? {} : { min: 1 })}
          className={sel}
        />
      </label>
      {kind === "receive" && (
        <label className={field}>
          Unit cost (CAD, blank = catalogue cost)
          <input name="unitCost" inputMode="decimal" className={sel} />
        </label>
      )}
      <label className={field}>
        {kind === "adjust" ? "Reason (required)" : "Note"}
        <input name="note" maxLength={300} required={kind === "adjust"} className={sel} />
      </label>
      {kind === "adjust" && (
        <label className="flex min-h-11 items-center gap-2 text-[15px]">
          <input type="checkbox" name="writeOff" className="size-5 accent-green" /> Write-off
          (damaged, expired, lost)
        </label>
      )}
    </FormDialog>
  );
}
