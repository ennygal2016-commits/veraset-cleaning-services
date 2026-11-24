"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { savePromoAction } from "@/server/actions/marketing";

import { inputClass, labelClass, primaryBtn, secondaryBtn } from "./ui";

export type PromoValues = {
  id?: string;
  code: string;
  description: string;
  type: "PERCENT" | "FIXED";
  value: string;
  maxRedemptions: string;
  perClientLimit: string;
  firstCleanOnly: boolean;
  minSubtotal: string;
  serviceIds: string[];
  startsAt: string;
  expiresAt: string;
  active: boolean;
};

const EMPTY: PromoValues = {
  code: "",
  description: "",
  type: "PERCENT",
  value: "",
  maxRedemptions: "",
  perClientLimit: "1",
  firstCleanOnly: false,
  minSubtotal: "",
  serviceIds: [],
  startsAt: "",
  expiresAt: "",
  active: true,
};

/** Create or edit a promo code: % or $, first clean only, limits, dates, minimum spend, services. */
export function PromoDialog({
  initial,
  services,
  trigger,
}: {
  initial?: PromoValues;
  services: { id: string; name: string }[];
  trigger: React.ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState<PromoValues>(initial ?? EMPTY);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const set = <K extends keyof PromoValues>(k: K, val: PromoValues[K]) =>
    setV((s) => ({ ...s, [k]: val }));
  const n = (s: string) => (s.trim() === "" ? null : Number(s));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await savePromoAction({
        id: v.id,
        code: v.code,
        description: v.description,
        type: v.type,
        value: Number(v.value),
        maxRedemptions: n(v.maxRedemptions),
        perClientLimit: Number(v.perClientLimit || 1),
        firstCleanOnly: v.firstCleanOnly,
        minSubtotal: n(v.minSubtotal),
        serviceIds: v.serviceIds,
        startsAt: v.startsAt ? new Date(`${v.startsAt}T00:00:00`).toISOString() : "",
        expiresAt: v.expiresAt ? new Date(`${v.expiresAt}T23:59:59`).toISOString() : "",
        active: v.active,
      });
      if (!r.ok) return setError(r.error);
      toast.success("Promo saved");
      setOpen(false);
      if (!v.id) setV(EMPTY);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (setOpen(o), setError(null))}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{v.id ? `Edit ${initial?.code}` : "New promo code"}</DialogTitle>
          <DialogDescription>
            Applied in the booking wizard and on invoices. HST is charged on the discounted price.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Code
              <input
                className={`${inputClass} uppercase`}
                value={v.code}
                onChange={(e) => set("code", e.target.value.toUpperCase())}
                maxLength={30}
                required
              />
            </label>
            <label className={labelClass}>
              Description
              <input
                className={inputClass}
                value={v.description}
                onChange={(e) => set("description", e.target.value)}
                maxLength={200}
              />
            </label>
            <label className={labelClass}>
              Discount type
              <select
                className={inputClass}
                value={v.type}
                onChange={(e) => set("type", e.target.value as "PERCENT")}
              >
                <option value="PERCENT">Percentage</option>
                <option value="FIXED">Fixed amount</option>
              </select>
            </label>
            <label className={labelClass}>
              {v.type === "PERCENT" ? "Percent off" : "Dollars off"}
              <input
                className={inputClass}
                inputMode="decimal"
                value={v.value}
                onChange={(e) => set("value", e.target.value)}
                required
              />
            </label>
            <label className={labelClass}>
              Total uses (blank = unlimited)
              <input
                className={inputClass}
                inputMode="numeric"
                value={v.maxRedemptions}
                onChange={(e) => set("maxRedemptions", e.target.value)}
              />
            </label>
            <label className={labelClass}>
              Uses per client
              <input
                className={inputClass}
                inputMode="numeric"
                value={v.perClientLimit}
                onChange={(e) => set("perClientLimit", e.target.value)}
              />
            </label>
            <label className={labelClass}>
              Minimum spend before tax ($)
              <input
                className={inputClass}
                inputMode="decimal"
                value={v.minSubtotal}
                onChange={(e) => set("minSubtotal", e.target.value)}
              />
            </label>
            <span />
            <label className={labelClass}>
              Starts
              <input
                type="date"
                className={inputClass}
                value={v.startsAt}
                onChange={(e) => set("startsAt", e.target.value)}
              />
            </label>
            <label className={labelClass}>
              Expires
              <input
                type="date"
                className={inputClass}
                value={v.expiresAt}
                onChange={(e) => set("expiresAt", e.target.value)}
              />
            </label>
          </div>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-semibold text-ink-2">
              Services (none ticked = all services)
            </legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {services.map((s) => (
                <label key={s.id} className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
                  <input
                    type="checkbox"
                    className="size-5 accent-green"
                    checked={v.serviceIds.includes(s.id)}
                    onChange={(e) =>
                      set(
                        "serviceIds",
                        e.target.checked
                          ? [...v.serviceIds, s.id]
                          : v.serviceIds.filter((x) => x !== s.id),
                      )
                    }
                  />
                  {s.name}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={v.firstCleanOnly}
              onChange={(e) => set("firstCleanOnly", e.target.checked)}
            />
            First clean only (new clients)
          </label>
          <label className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={v.active}
              onChange={(e) => set("active", e.target.checked)}
            />
            Active
          </label>
          {error && (
            <p role="alert" className="text-coral">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryBtn} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className={primaryBtn} disabled={pending}>
              {pending ? "Saving…" : "Save promo"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
