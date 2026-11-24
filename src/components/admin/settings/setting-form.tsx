"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { inputClass, labelClass, primaryBtn } from "@/components/admin/marketing/ui";
import { saveSettingAction } from "@/server/actions/settings";

/**
 * Generic editor for a JSON Setting row. Fields declare how the stored integer maps to what people
 * type: money ($ ⇄ cents), percent (% ⇄ basis points), hours/minutes/ints as-is, text, select, checkbox.
 */
export type Field =
  | {
      name: string;
      label: string;
      kind: "text" | "email" | "tel" | "time";
      hint?: string;
      required?: boolean;
      maxLength?: number;
    }
  | {
      name: string;
      label: string;
      kind: "int" | "money" | "percent";
      hint?: string;
      suffix?: string;
      min?: number;
      max?: number;
    }
  | {
      name: string;
      label: string;
      kind: "select";
      hint?: string;
      options: { value: string; label: string }[];
    }
  | { name: string; label: string; kind: "checkbox"; hint?: string };

type Values = Record<string, unknown>;

const toForm = (f: Field, v: unknown): string | boolean => {
  if (f.kind === "checkbox") return Boolean(v);
  if (v === null || v === undefined) return "";
  if (f.kind === "money" || f.kind === "percent")
    return (Number(v) / 100).toFixed(2).replace(/\.00$/, "");
  return String(v);
};
const fromForm = (f: Field, v: string | boolean): unknown => {
  if (f.kind === "checkbox") return Boolean(v);
  const s = String(v).trim();
  if (f.kind === "money" || f.kind === "percent")
    return s === "" ? 0 : Math.round(Number(s.replace(/[$,%]/g, "")) * 100);
  if (f.kind === "int") return s === "" ? 0 : Number(s);
  return s;
};

export function SettingForm({
  settingKey,
  fields,
  value,
  canEdit,
  submitLabel = "Save",
  columns = 2,
  idPrefix,
}: {
  settingKey: string;
  fields: Field[];
  value: Values;
  canEdit: boolean;
  submitLabel?: string;
  columns?: 1 | 2 | 3;
  idPrefix?: string;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [state, setState] = React.useState(() =>
    Object.fromEntries(fields.map((f) => [f.name, toForm(f, value[f.name])])),
  );
  const [error, setError] = React.useState<string | null>(null);
  const prefix = idPrefix ?? settingKey.replace(/\W/g, "-");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const next = {
      ...value,
      ...Object.fromEntries(fields.map((f) => [f.name, fromForm(f, state[f.name]!)])),
    };
    start(async () => {
      const r = await saveSettingAction(settingKey, next);
      if (!r.ok) {
        setError(r.error);
        return void toast.error(r.error);
      }
      toast.success(r.changed ? "Saved" : "No changes");
      router.refresh();
    });
  };

  const grid = columns === 3 ? "sm:grid-cols-3" : columns === 2 ? "sm:grid-cols-2" : "";
  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4"
      aria-describedby={error ? `${prefix}-err` : undefined}
    >
      <fieldset disabled={!canEdit || pending} className={`grid gap-4 ${grid}`}>
        {fields.map((f) => {
          const id = `${prefix}-${f.name}`;
          const hint = f.hint ? (
            <span id={`${id}-hint`} className="text-xs font-normal text-ink-muted">
              {f.hint}
            </span>
          ) : null;
          if (f.kind === "checkbox")
            return (
              <label
                key={f.name}
                htmlFor={id}
                className="flex min-h-11 items-center gap-3 text-[15px] font-semibold text-ink sm:col-span-full"
              >
                <input
                  id={id}
                  type="checkbox"
                  className="size-5 accent-green"
                  checked={Boolean(state[f.name])}
                  onChange={(e) => setState((s) => ({ ...s, [f.name]: e.target.checked }))}
                  aria-describedby={f.hint ? `${id}-hint` : undefined}
                />
                <span className="flex flex-col">
                  {f.label}
                  {hint}
                </span>
              </label>
            );
          return (
            <label key={f.name} htmlFor={id} className={labelClass}>
              {f.label}
              {f.kind === "select" ? (
                <select
                  id={id}
                  className={inputClass}
                  value={String(state[f.name])}
                  onChange={(e) => setState((s) => ({ ...s, [f.name]: e.target.value }))}
                  aria-describedby={f.hint ? `${id}-hint` : undefined}
                >
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="flex items-center gap-2">
                  {f.kind === "money" && (
                    <span aria-hidden className="text-ink-2">
                      $
                    </span>
                  )}
                  <input
                    id={id}
                    className={inputClass}
                    type={
                      f.kind === "int" || f.kind === "money" || f.kind === "percent"
                        ? "number"
                        : f.kind
                    }
                    inputMode={
                      f.kind === "int"
                        ? "numeric"
                        : f.kind === "money" || f.kind === "percent"
                          ? "decimal"
                          : undefined
                    }
                    step={
                      f.kind === "money" || f.kind === "percent"
                        ? "0.01"
                        : f.kind === "int"
                          ? "1"
                          : undefined
                    }
                    min={"min" in f ? f.min : undefined}
                    max={"max" in f ? f.max : undefined}
                    required={"required" in f ? f.required : f.kind !== "text"}
                    maxLength={"maxLength" in f ? f.maxLength : undefined}
                    value={String(state[f.name])}
                    onChange={(e) => setState((s) => ({ ...s, [f.name]: e.target.value }))}
                    aria-describedby={f.hint ? `${id}-hint` : undefined}
                  />
                  {f.kind === "percent" && (
                    <span aria-hidden className="text-ink-2">
                      %
                    </span>
                  )}
                  {"suffix" in f && f.suffix && (
                    <span className="text-sm whitespace-nowrap text-ink-2">{f.suffix}</span>
                  )}
                </span>
              )}
              {hint}
            </label>
          );
        })}
      </fieldset>
      {error && (
        <p id={`${prefix}-err`} role="alert" className="text-sm font-semibold text-coral">
          {error}
        </p>
      )}
      {canEdit && (
        <div>
          <button type="submit" className={primaryBtn} disabled={pending}>
            {pending ? "Saving…" : submitLabel}
          </button>
        </div>
      )}
    </form>
  );
}
