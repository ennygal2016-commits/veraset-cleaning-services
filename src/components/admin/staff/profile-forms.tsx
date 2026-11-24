"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { StaffInput } from "@/server/services/staff/profile";
import {
  revealSensitiveAction,
  updateSensitiveAction,
  updateStaffAction,
} from "@/server/actions/staff";

export const sel =
  "min-h-11 w-full rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green disabled:opacity-60";
export const lbl = "flex flex-col gap-1 text-sm font-semibold text-ink-2";

export function useRun() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const run = (
    fn: () => Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string, string> }>,
    ok: string,
    after?: () => void,
    onErr?: (e: Record<string, string>) => void,
  ) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        onErr?.(r.fieldErrors ?? {});
        return void toast.error(r.error ?? "Couldn't save.");
      }
      toast.success(ok);
      after?.();
      router.refresh();
    });
  return { run, pending };
}

type Values = Required<
  Pick<
    StaffInput,
    "firstName" | "lastName" | "employmentType" | "status" | "maxHoursPerWeek" | "hasVehicle"
  >
> & {
  preferredName: string;
  phone: string;
  employeeNumber: string;
  hireDate: string;
  backgroundCheckDate: string;
  skills: string;
  languages: string;
  zoneIds: string[];
  emergencyContactName: string;
  emergencyContactPhone: string;
  shirt: string;
  pants: string;
  shoes: string;
  gloves: string;
  roleKeys: ("CLEANER" | "TEAM_LEAD")[];
};

export function StaffProfileForm({
  staffId,
  initial,
  zones,
  canEdit,
}: {
  staffId: string;
  initial: Values;
  zones: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const { run, pending } = useRun();
  const [v, setV] = React.useState(initial);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setV((s) => ({
      ...s,
      [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value,
    }));
  const F = (k: keyof Values, label: string, type = "text") => (
    <label className={lbl}>
      {label}
      <input
        type={type}
        className={sel}
        value={String(v[k] ?? "")}
        onChange={set(k)}
        disabled={!canEdit}
      />
      {errors[k] && <span className="text-sm font-medium text-coral">{errors[k]}</span>}
    </label>
  );
  return (
    <form
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        const split = (s: string) =>
          s
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean);
        run(
          () =>
            updateStaffAction(staffId, {
              ...v,
              maxHoursPerWeek: Number(v.maxHoursPerWeek),
              skills: split(v.skills),
              languages: split(v.languages),
              uniformSizes: { shirt: v.shirt, pants: v.pants, shoes: v.shoes, gloves: v.gloves },
            }),
          "Profile saved",
          () => setErrors({}),
          setErrors,
        );
      }}
    >
      {F("firstName", "First name")}
      {F("lastName", "Last name")}
      {F("preferredName", "Preferred name")}
      {F("phone", "Phone", "tel")}
      {F("employeeNumber", "Employee #")}
      <label className={lbl}>
        Employment type
        <select
          className={sel}
          value={v.employmentType}
          onChange={set("employmentType")}
          disabled={!canEdit}
        >
          <option value="EMPLOYEE">Employee</option>
          <option value="CONTRACTOR">Contractor</option>
        </select>
      </label>
      <label className={lbl}>
        Status
        <select className={sel} value={v.status} onChange={set("status")} disabled={!canEdit}>
          <option value="APPLICANT">Applicant</option>
          <option value="ONBOARDING">Onboarding</option>
          <option value="ACTIVE">Active</option>
          <option value="ON_LEAVE">On leave</option>
          <option value="OFFBOARDED">Offboarded</option>
        </select>
      </label>
      {F("hireDate", "Hire date", "date")}
      {F("maxHoursPerWeek", "Max hours / week", "number")}
      <fieldset className="flex flex-col gap-1 sm:col-span-2 lg:col-span-3" disabled={!canEdit}>
        <legend className="text-sm font-semibold text-ink-2">Roles</legend>
        <div className="flex flex-wrap gap-4">
          {(["CLEANER", "TEAM_LEAD"] as const).map((r) => (
            <label key={r} className="flex min-h-11 items-center gap-2 text-[15px]">
              <input
                type="checkbox"
                className="size-5 accent-green"
                checked={v.roleKeys.includes(r)}
                onChange={(e) =>
                  setV((s) => ({
                    ...s,
                    roleKeys: e.target.checked
                      ? [...s.roleKeys, r]
                      : s.roleKeys.filter((x) => x !== r),
                  }))
                }
              />
              {r === "CLEANER" ? "Cleaner" : "Team lead"}
            </label>
          ))}
          <label className="flex min-h-11 items-center gap-2 text-[15px]">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={v.hasVehicle}
              onChange={set("hasVehicle")}
            />{" "}
            Has a vehicle
          </label>
        </div>
      </fieldset>
      {F("skills", "Skills (comma separated)")}
      {F("languages", "Languages (comma separated)")}
      {F("backgroundCheckDate", "Background check date", "date")}
      <fieldset className="flex flex-col gap-1 sm:col-span-2 lg:col-span-3" disabled={!canEdit}>
        <legend className="text-sm font-semibold text-ink-2">Zones</legend>
        <div className="flex flex-wrap gap-2">
          {zones.map((z) => (
            <label
              key={z.id}
              className="flex min-h-11 items-center gap-2 rounded-pill border border-line px-3 text-sm has-[:checked]:border-green has-[:checked]:bg-green-tint"
            >
              <input
                type="checkbox"
                className="size-4 accent-green"
                checked={v.zoneIds.includes(z.id)}
                onChange={(e) =>
                  setV((s) => ({
                    ...s,
                    zoneIds: e.target.checked
                      ? [...s.zoneIds, z.id]
                      : s.zoneIds.filter((x) => x !== z.id),
                  }))
                }
              />
              {z.name}
            </label>
          ))}
        </div>
      </fieldset>
      {F("emergencyContactName", "Emergency contact")}
      {F("emergencyContactPhone", "Emergency phone", "tel")}
      <div className="grid grid-cols-4 gap-2 sm:col-span-2 lg:col-span-1">
        {(["shirt", "pants", "shoes", "gloves"] as const).map((k) => (
          <label key={k} className={lbl}>
            <span className="capitalize">{k}</span>
            <input className={sel} value={v[k]} onChange={set(k)} disabled={!canEdit} />
          </label>
        ))}
      </div>
      {canEdit && (
        <div className="sm:col-span-2 lg:col-span-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save profile"}
          </Button>
        </div>
      )}
    </form>
  );
}

/** SIN and bank details: masked; "Reveal (logged)" needs staff.sensitive.reveal and writes an audit entry. */
export function SensitivePanel({
  staffId,
  masked,
  canReveal,
  canEdit,
}: {
  staffId: string;
  masked: { sin: string | null; bank: string | null };
  canReveal: boolean;
  canEdit: boolean;
}) {
  const { run, pending } = useRun();
  const [shown, setShown] = React.useState<{ sin: string | null; bank: string | null } | null>(
    null,
  );
  const [edit, setEdit] = React.useState({ sin: "", bank: "" });
  const [busy, start] = React.useTransition();
  return (
    <div className="flex flex-col gap-3" data-sensitive>
      <p className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.06em] text-ink-muted uppercase">
        <Lock aria-hidden className="size-3.5" /> Payroll details (encrypted)
      </p>
      <dl className="grid grid-cols-[120px_1fr] gap-y-1 text-[15px]">
        <dt className="text-ink-muted">SIN</dt>
        <dd className="font-mono" aria-live="polite">
          {shown ? (shown.sin ?? "—") : (masked.sin ?? "Not on file")}
        </dd>
        <dt className="text-ink-muted">Bank account</dt>
        <dd className="font-mono" aria-live="polite">
          {shown ? (shown.bank ?? "—") : (masked.bank ?? "Not on file")}
        </dd>
      </dl>
      {canReveal &&
        (masked.sin || masked.bank) &&
        (shown ? (
          <Button size="sm" variant="ghost" className="self-start" onClick={() => setShown(null)}>
            <EyeOff aria-hidden /> Hide
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            disabled={busy}
            onClick={() =>
              start(async () => {
                const r = await revealSensitiveAction(staffId);
                if (!r.ok) return void toast.error(r.error);
                setShown({ sin: r.sin, bank: r.bank });
                toast.message("Revealed — recorded in the audit log.");
              })
            }
          >
            <Eye aria-hidden /> Reveal (logged)
          </Button>
        ))}
      {canEdit && canReveal && (
        <form
          className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => updateSensitiveAction(staffId, edit),
              "Payroll details saved",
              () => setEdit({ sin: "", bank: "" }),
            );
          }}
        >
          <label className={lbl}>
            New SIN
            <input
              className={sel}
              value={edit.sin}
              onChange={(e) => setEdit({ ...edit, sin: e.target.value })}
              autoComplete="off"
              placeholder="Leave blank to keep"
            />
          </label>
          <label className={lbl}>
            New bank (transit-institution-account)
            <input
              className={sel}
              value={edit.bank}
              onChange={(e) => setEdit({ ...edit, bank: e.target.value })}
              autoComplete="off"
              placeholder="12345-004-1234567"
            />
          </label>
          <Button
            type="submit"
            size="sm"
            className="self-end"
            disabled={pending || (!edit.sin && !edit.bank)}
          >
            Save
          </Button>
        </form>
      )}
    </div>
  );
}
