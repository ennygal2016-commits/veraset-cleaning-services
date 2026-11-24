"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { inputClass, labelClass, primaryBtn, secondaryBtn } from "@/components/admin/marketing/ui";
import { saveAddOnAction, updateServiceAction } from "@/server/actions/settings";

type Opt = { id: string; name: string };
export type ServiceRow = {
  id: string;
  name: string;
  category: string;
  active: boolean;
  bookableOnline: boolean;
  taxable: boolean;
  defaultTeamSize: number;
  requiredSkill: string | null;
  checklistTemplateId: string | null;
  sortOrder: number;
  addOnIds: string[];
};
export type AddOnRow = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  extraMinutes: number;
  taxable: boolean;
  active: boolean;
  sortOrder: number;
  serviceIds: string[];
};

function useSave() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error ?? "That didn't work.");
      toast.success("Saved");
      done?.();
      router.refresh();
    });
  return { pending, run };
}

const Check = ({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) => (
  <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink">
    <input
      type="checkbox"
      className="size-5 accent-green"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
    {label}
  </label>
);

export function ServiceEditor({
  service,
  addOns,
  checklists,
  canEdit,
}: {
  service: ServiceRow;
  addOns: Opt[];
  checklists: Opt[];
  canEdit: boolean;
}) {
  const { pending, run } = useSave();
  const [f, setF] = React.useState({
    ...service,
    requiredSkill: service.requiredSkill ?? "",
    checklistTemplateId: service.checklistTemplateId ?? "",
  });
  const set = (patch: Partial<typeof f>) => setF((s) => ({ ...s, ...patch }));
  const p = `svc-${service.id}`;
  return (
    <form
      aria-label={`Edit ${service.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateServiceAction(service.id, { ...f, addOnIds: f.addOnIds }));
      }}
      className="flex flex-col gap-3"
    >
      <fieldset disabled={!canEdit || pending} className="grid gap-3 sm:grid-cols-4">
        <label className={`${labelClass} sm:col-span-2`} htmlFor={`${p}-name`}>
          Name
          <input
            id={`${p}-name`}
            className={inputClass}
            value={f.name}
            onChange={(e) => set({ name: e.target.value })}
            required
            minLength={2}
          />
        </label>
        <label className={labelClass} htmlFor={`${p}-team`}>
          Default team size
          <input
            id={`${p}-team`}
            type="number"
            min={1}
            max={8}
            className={inputClass}
            value={f.defaultTeamSize}
            onChange={(e) => set({ defaultTeamSize: Number(e.target.value) })}
          />
        </label>
        <label className={labelClass} htmlFor={`${p}-sort`}>
          Sort order
          <input
            id={`${p}-sort`}
            type="number"
            min={0}
            max={999}
            className={inputClass}
            value={f.sortOrder}
            onChange={(e) => set({ sortOrder: Number(e.target.value) })}
          />
        </label>
        <label className={`${labelClass} sm:col-span-2`} htmlFor={`${p}-cl`}>
          Default checklist
          <select
            id={`${p}-cl`}
            className={inputClass}
            value={f.checklistTemplateId}
            onChange={(e) => set({ checklistTemplateId: e.target.value })}
          >
            <option value="">None</option>
            {checklists.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className={`${labelClass} sm:col-span-2`} htmlFor={`${p}-skill`}>
          Required skill
          <input
            id={`${p}-skill`}
            className={inputClass}
            value={f.requiredSkill}
            onChange={(e) => set({ requiredSkill: e.target.value })}
            placeholder="e.g. post-construction"
          />
        </label>
        <div className="flex flex-wrap gap-x-5 sm:col-span-4">
          <Check label="Active" checked={f.active} onChange={(v) => set({ active: v })} />
          <Check
            label="Bookable online"
            checked={f.bookableOnline}
            onChange={(v) => set({ bookableOnline: v })}
          />
          <Check label="Taxable (HST)" checked={f.taxable} onChange={(v) => set({ taxable: v })} />
        </div>
        <fieldset className="sm:col-span-4">
          <legend className="text-sm font-semibold text-ink-2">Add-ons offered</legend>
          <div className="flex flex-wrap gap-x-5">
            {addOns.map((a) => (
              <Check
                key={a.id}
                label={a.name}
                checked={f.addOnIds.includes(a.id)}
                onChange={(v) =>
                  set({
                    addOnIds: v ? [...f.addOnIds, a.id] : f.addOnIds.filter((x) => x !== a.id),
                  })
                }
              />
            ))}
          </div>
        </fieldset>
      </fieldset>
      {canEdit && (
        <div>
          <button type="submit" className={primaryBtn} disabled={pending}>
            Save {service.name}
          </button>
        </div>
      )}
    </form>
  );
}

const blankAddOn = {
  name: "",
  description: "",
  price: "",
  extraMinutes: 0,
  taxable: true,
  active: true,
  sortOrder: 0,
  serviceIds: [] as string[],
};

export function AddOnForm({
  addOn,
  services,
  canEdit,
}: {
  addOn: AddOnRow | null;
  services: Opt[];
  canEdit: boolean;
}) {
  const { pending, run } = useSave();
  const init = addOn
    ? { ...addOn, description: addOn.description ?? "", price: (addOn.priceCents / 100).toFixed(2) }
    : blankAddOn;
  const [f, setF] = React.useState(init);
  const set = (patch: Partial<typeof f>) => setF((s) => ({ ...s, ...patch }));
  const p = `ao-${addOn?.id ?? "new"}`;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const priceCents = Math.round(Number(String(f.price).replace(/[$,]/g, "")) * 100);
    if (!Number.isFinite(priceCents)) return void toast.error("Enter a price.");
    run(
      () =>
        saveAddOnAction(addOn?.id ?? null, {
          name: f.name,
          description: f.description,
          priceCents,
          extraMinutes: f.extraMinutes,
          taxable: f.taxable,
          active: f.active,
          sortOrder: f.sortOrder,
          serviceIds: f.serviceIds,
        }),
      () => !addOn && setF(blankAddOn),
    );
  };
  return (
    <form
      aria-label={addOn ? `Edit ${addOn.name}` : "New add-on"}
      onSubmit={submit}
      className="flex flex-col gap-3"
    >
      <fieldset disabled={!canEdit || pending} className="grid gap-3 sm:grid-cols-4">
        <label className={`${labelClass} sm:col-span-2`} htmlFor={`${p}-name`}>
          Name
          <input
            id={`${p}-name`}
            className={inputClass}
            value={f.name}
            onChange={(e) => set({ name: e.target.value })}
            required
            minLength={2}
          />
        </label>
        <label className={labelClass} htmlFor={`${p}-price`}>
          Price ($, before tax)
          <input
            id={`${p}-price`}
            inputMode="decimal"
            className={inputClass}
            value={f.price}
            onChange={(e) => set({ price: e.target.value })}
            required
            pattern="\$?\d+(\.\d{1,2})?"
          />
        </label>
        <label className={labelClass} htmlFor={`${p}-min`}>
          Extra minutes
          <input
            id={`${p}-min`}
            type="number"
            min={0}
            max={600}
            className={inputClass}
            value={f.extraMinutes}
            onChange={(e) => set({ extraMinutes: Number(e.target.value) })}
          />
        </label>
        <label className={`${labelClass} sm:col-span-3`} htmlFor={`${p}-desc`}>
          Description
          <input
            id={`${p}-desc`}
            className={inputClass}
            value={f.description}
            onChange={(e) => set({ description: e.target.value })}
            maxLength={240}
          />
        </label>
        <label className={labelClass} htmlFor={`${p}-sort`}>
          Sort order
          <input
            id={`${p}-sort`}
            type="number"
            min={0}
            max={999}
            className={inputClass}
            value={f.sortOrder}
            onChange={(e) => set({ sortOrder: Number(e.target.value) })}
          />
        </label>
        <div className="flex flex-wrap gap-x-5 sm:col-span-4">
          <Check label="Active" checked={f.active} onChange={(v) => set({ active: v })} />
          <Check label="Taxable (HST)" checked={f.taxable} onChange={(v) => set({ taxable: v })} />
        </div>
        <fieldset className="sm:col-span-4">
          <legend className="text-sm font-semibold text-ink-2">Offered with</legend>
          <div className="flex flex-wrap gap-x-5">
            {services.map((s) => (
              <Check
                key={s.id}
                label={s.name}
                checked={f.serviceIds.includes(s.id)}
                onChange={(v) =>
                  set({
                    serviceIds: v
                      ? [...f.serviceIds, s.id]
                      : f.serviceIds.filter((x) => x !== s.id),
                  })
                }
              />
            ))}
          </div>
        </fieldset>
      </fieldset>
      {canEdit && (
        <div>
          <button type="submit" className={addOn ? secondaryBtn : primaryBtn} disabled={pending}>
            {addOn ? `Save ${addOn.name}` : "Add add-on"}
          </button>
        </div>
      )}
    </form>
  );
}
