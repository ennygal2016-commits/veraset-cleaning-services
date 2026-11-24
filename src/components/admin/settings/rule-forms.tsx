"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { inputClass, labelClass, primaryBtn } from "@/components/admin/marketing/ui";
import { AMOUNT_TYPES_FOR, RULE_TYPE_LABEL } from "@/lib/settings/pricing-rules";
import { changeRuleAction, createRuleAction } from "@/server/actions/settings";

const UNIT = { FIXED_CENTS: "$", PERCENT_BPS: "%", MINUTES: "minutes" } as const;

/** Change a rule = a new version. Blank date = effective now; a date = from midnight (Toronto). */
export function RuleChangeForm({
  ruleId,
  ruleName,
  amountType,
  current,
}: {
  ruleId: string;
  ruleName: string;
  amountType: keyof typeof UNIT;
  current: string;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [amount, setAmount] = React.useState("");
  const [effective, setEffective] = React.useState("");
  const [note, setNote] = React.useState("");
  const p = `rule-${ruleId}`;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await changeRuleAction(ruleId, { amount, effective, note });
      if (!r.ok) return void toast.error(r.error);
      toast.success(effective ? `Change scheduled for ${effective}` : `${ruleName} updated`);
      setAmount("");
      setEffective("");
      setNote("");
      router.refresh();
    });
  };
  return (
    <form
      onSubmit={submit}
      aria-label={`Change ${ruleName}`}
      className="flex flex-wrap items-end gap-3"
    >
      <label className={labelClass} htmlFor={`${p}-amt`}>
        New amount ({UNIT[amountType]})
        <input
          id={`${p}-amt`}
          className={`${inputClass} w-36`}
          inputMode="decimal"
          required
          value={amount}
          placeholder={current}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      <label className={labelClass} htmlFor={`${p}-eff`}>
        Effective from <span className="font-normal text-ink-muted">(blank = now)</span>
        <input
          id={`${p}-eff`}
          type="date"
          className={`${inputClass} w-44`}
          value={effective}
          onChange={(e) => setEffective(e.target.value)}
        />
      </label>
      <label className={`${labelClass} min-w-48 flex-1`} htmlFor={`${p}-note`}>
        Note
        <input
          id={`${p}-note`}
          className={inputClass}
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Why (kept in the audit log)"
        />
      </label>
      <button type="submit" className={primaryBtn} disabled={pending}>
        {pending ? "Saving…" : "Save change"}
      </button>
    </form>
  );
}

const TYPES = Object.keys(RULE_TYPE_LABEL) as (keyof typeof RULE_TYPE_LABEL)[];

export function NewRuleForm({ services }: { services: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [f, setF] = React.useState({
    name: "",
    type: "PET_SURCHARGE" as (typeof TYPES)[number],
    serviceId: "",
    amountType: "FIXED_CENTS",
    amount: "",
    condKey: "",
    condValue: "",
    priority: 100,
    effective: "",
  });
  const set = (patch: Partial<typeof f>) => setF((s) => ({ ...s, ...patch }));
  const allowed = AMOUNT_TYPES_FOR[f.type];
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await createRuleAction(f);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Rule added");
      set({ name: "", amount: "", condKey: "", condValue: "" });
      router.refresh();
    });
  };
  return (
    <form onSubmit={submit} aria-label="New pricing rule" className="grid gap-3 sm:grid-cols-3">
      <label className={labelClass}>
        Name
        <input
          className={inputClass}
          required
          minLength={3}
          maxLength={80}
          value={f.name}
          onChange={(e) => set({ name: e.target.value })}
        />
      </label>
      <label className={labelClass}>
        Type
        <select
          className={inputClass}
          value={f.type}
          onChange={(e) => {
            const t = e.target.value as (typeof TYPES)[number];
            set({ type: t, amountType: AMOUNT_TYPES_FOR[t][0]! });
          }}
        >
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {RULE_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Applies to
        <select
          className={inputClass}
          value={f.serviceId}
          onChange={(e) => set({ serviceId: e.target.value })}
        >
          <option value="">All services</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Amount type
        <select
          className={inputClass}
          value={f.amountType}
          onChange={(e) => set({ amountType: e.target.value })}
        >
          {allowed.map((a) => (
            <option key={a} value={a}>
              {a === "FIXED_CENTS"
                ? "Dollar amount"
                : a === "PERCENT_BPS"
                  ? "Percentage"
                  : "Minutes"}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Amount
        <input
          className={inputClass}
          inputMode="decimal"
          required
          value={f.amount}
          onChange={(e) => set({ amount: e.target.value })}
        />
      </label>
      <label className={labelClass}>
        Effective from
        <input
          type="date"
          className={inputClass}
          value={f.effective}
          onChange={(e) => set({ effective: e.target.value })}
        />
      </label>
      <label className={labelClass}>
        Only when
        <select
          className={inputClass}
          value={f.condKey}
          onChange={(e) => set({ condKey: e.target.value })}
        >
          <option value="">Always</option>
          <option value="frequency">Frequency is…</option>
          <option value="sizeBand">Size band is…</option>
          <option value="dirtiness">Dirtiness level is…</option>
        </select>
      </label>
      <label className={labelClass}>
        Condition value
        <input
          className={inputClass}
          disabled={!f.condKey}
          value={f.condValue}
          placeholder={
            f.condKey === "frequency"
              ? "BIWEEKLY"
              : f.condKey === "sizeBand"
                ? "UNDER_1000"
                : f.condKey === "dirtiness"
                  ? "3"
                  : ""
          }
          onChange={(e) => set({ condValue: e.target.value })}
        />
      </label>
      <label className={labelClass}>
        Priority
        <input
          type="number"
          min={0}
          max={1000}
          className={inputClass}
          value={f.priority}
          onChange={(e) => set({ priority: Number(e.target.value) })}
        />
        <span className="text-xs font-normal text-ink-muted">Lower wins when two rules match</span>
      </label>
      <div className="sm:col-span-3">
        <button type="submit" className={primaryBtn} disabled={pending}>
          Add rule
        </button>
      </div>
    </form>
  );
}
