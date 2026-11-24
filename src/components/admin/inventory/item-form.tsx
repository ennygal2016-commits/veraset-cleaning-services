"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { saveItemAction } from "@/server/actions/inventory";

import { nativeSelectClass as sel } from "../leads/native-select";

export type ItemValues = {
  id?: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  unitCost: string;
  reorderPoint: string;
  reorderQty: string;
  supplierId: string;
  sdsUrl: string;
  active: boolean;
  sdsName: string | null;
};
const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";

/** Catalogue item: unit, cost, supplier, reorder point/qty, SDS (PDF upload or link) for chemicals. */
export function ItemForm({
  values,
  suppliers,
  categories,
  canEdit,
}: {
  values: ItemValues;
  suppliers: { id: string; name: string }[];
  categories: string[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <form
      aria-label="Item details"
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        if (values.id) fd.set("id", values.id);
        start(async () => {
          const r = await saveItemAction(fd);
          if (!r.ok) return setError(r.error);
          setError(null);
          toast.success(r.message ?? "Saved");
          if (!values.id && r.id) router.push(`/admin/inventory/${r.id}`);
          else router.refresh();
        });
      }}
    >
      <fieldset disabled={!canEdit || pending} className="contents">
        <label className={field}>
          Name
          <input
            name="name"
            required
            minLength={2}
            maxLength={120}
            defaultValue={values.name}
            className={sel}
          />
        </label>
        <label className={field}>
          SKU
          <input
            name="sku"
            required
            minLength={2}
            maxLength={30}
            defaultValue={values.sku}
            className={`${sel} uppercase`}
          />
        </label>
        <label className={field}>
          Category
          <input
            name="category"
            required
            list="item-categories"
            defaultValue={values.category}
            className={sel}
          />
          <datalist id="item-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className={field}>
          Unit (what one is)
          <input
            name="unit"
            required
            maxLength={40}
            defaultValue={values.unit}
            placeholder="946 mL bottle"
            className={sel}
          />
        </label>
        <label className={field}>
          Unit cost (CAD)
          <input
            name="unitCost"
            required
            inputMode="decimal"
            defaultValue={values.unitCost}
            className={sel}
          />
        </label>
        <label className={field}>
          Supplier
          <select name="supplierId" defaultValue={values.supplierId} className={sel}>
            <option value="">None</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          Reorder point (warehouse + office)
          <input
            name="reorderPoint"
            type="number"
            min={0}
            required
            defaultValue={values.reorderPoint}
            className={sel}
          />
        </label>
        <label className={field}>
          Reorder quantity
          <input
            name="reorderQty"
            type="number"
            min={0}
            required
            defaultValue={values.reorderQty}
            className={sel}
          />
        </label>
        <label className={field}>
          Safety Data Sheet (PDF){values.sdsName ? ` · current: ${values.sdsName}` : ""}
          <input name="sds" type="file" accept="application/pdf" className="min-h-11 text-[15px]" />
        </label>
        <label className={field}>
          …or SDS link
          <input
            name="sdsUrl"
            type="url"
            defaultValue={values.sdsUrl}
            placeholder="https://"
            className={sel}
          />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-[15px] sm:col-span-2">
          <input
            type="checkbox"
            name="active"
            defaultChecked={values.active}
            className="size-5 accent-green"
          />{" "}
          Active (shown in the catalogue and to cleaners)
        </label>
      </fieldset>
      {error && (
        <p role="alert" className="font-medium text-coral sm:col-span-2">
          {error}
        </p>
      )}
      {canEdit && (
        <Button type="submit" className="w-fit" disabled={pending}>
          {pending ? "Saving…" : values.id ? "Save item" : "Add item"}
        </Button>
      )}
    </form>
  );
}
