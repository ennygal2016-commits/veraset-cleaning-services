"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Lock } from "lucide-react";

import { ENTRY_METHODS, SIZE_BANDS } from "@/lib/booking";
import { CheckboxField, NativeSelect } from "@/components/marketing/forms/controls";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { savePropertyAction } from "@/server/actions/portal-account";
import type { PropertyInput } from "@/server/services/portal/properties";

const TYPES = [
  ["HOUSE", "House"],
  ["CONDO", "Condo"],
  ["TOWNHOUSE", "Townhouse"],
  ["APARTMENT", "Apartment"],
  ["OFFICE", "Office"],
  ["RETAIL", "Retail"],
  ["CLINIC", "Clinic"],
  ["COMMERCIAL", "Commercial"],
  ["OTHER", "Other"],
] as const;
const ROOMS = ["Kitchen", "Bathrooms", "Bedrooms", "Living areas", "Other"] as const;
const CLEAR = "__clear__";

type Initial = Omit<PropertyInput, "accessCode" | "alarmCode" | "accessNotes"> & {
  hasAccessCode: boolean;
  hasAlarmCode: boolean;
  hasAccessNotes: boolean;
};

/** Secret field: never pre-filled. Leave blank to keep, type to replace, or clear. */
function SecretField({
  id,
  label,
  saved,
  value,
  onChange,
  multiline,
}: {
  id: string;
  label: string;
  saved: boolean;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
}) {
  const cleared = value === CLEAR;
  const hint = cleared
    ? "Will be removed when you save."
    : saved
      ? "Saved and encrypted. Leave blank to keep it, or type a new one."
      : "Encrypted. Shown to your team only on the day of a clean.";
  return (
    <FormField
      id={id}
      label={label}
      hint={
        <span className="inline-flex items-center gap-1">
          <Lock aria-hidden className="size-3.5" />
          {hint}
        </span>
      }
    >
      {multiline ? (
        <Textarea
          rows={2}
          value={cleared ? "" : value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={saved ? "••••••" : ""}
          disabled={cleared}
          autoComplete="off"
        />
      ) : (
        <Input
          value={cleared ? "" : value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={saved ? "••••••" : ""}
          disabled={cleared}
          autoComplete="off"
        />
      )}
    </FormField>
  );
}

export function PropertyForm({
  propertyId,
  initial,
  restricted,
}: {
  propertyId: string | null;
  initial: Initial;
  restricted: boolean;
}) {
  const router = useRouter();
  const [v, setV] = React.useState({ ...initial, accessCode: "", alarmCode: "", accessNotes: "" });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) =>
    setV((s) => ({ ...s, [k]: value }));
  const prefs = (v.roomPreferences ?? {}) as Record<string, string>;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await savePropertyAction(propertyId, v);
      if (!r.ok) {
        setErrors("fieldErrors" in r && r.fieldErrors ? r.fieldErrors : {});
        const fe = "fieldErrors" in r && r.fieldErrors ? r.fieldErrors : {};
        const shown = [
          "label",
          "line1",
          "line2",
          "city",
          "postalCode",
          "type",
          "sizeBand",
          "bedrooms",
          "bathrooms",
          "petNotes",
          "parkingNotes",
          "entryMethod",
        ];
        const hidden = Object.entries(fe)
          .filter(([k]) => !shown.includes(k))
          .map(([, m]) => m);
        setError(
          "error" in r && r.error
            ? r.error
            : hidden.length
              ? hidden.join(" ")
              : "Please check the highlighted fields.",
        );
        return;
      }
      toast.success(
        r.outsideArea
          ? "Saved. Note: this address is outside our current service area."
          : "Property saved.",
      );
      router.push(`/account/properties/${r.id}`);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-8" noValidate>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 font-display text-lg font-bold text-ink">Address</legend>
        <FormField
          id="label"
          label="Name (optional)"
          hint="e.g. Home, Cottage, Head office"
          error={errors.label}
        >
          <Input
            value={v.label ?? ""}
            onChange={(e) => set("label", e.target.value)}
            disabled={restricted}
          />
        </FormField>
        <FormField id="line1" label="Street address" error={errors.line1}>
          <Input
            value={v.line1}
            onChange={(e) => set("line1", e.target.value)}
            autoComplete="address-line1"
            disabled={restricted}
          />
        </FormField>
        <FormField id="line2" label="Unit / suite (optional)" error={errors.line2}>
          <Input
            value={v.line2 ?? ""}
            onChange={(e) => set("line2", e.target.value)}
            autoComplete="address-line2"
            disabled={restricted}
          />
        </FormField>
        <FormField id="city" label="City" error={errors.city}>
          <Input
            value={v.city}
            onChange={(e) => set("city", e.target.value)}
            autoComplete="address-level2"
            disabled={restricted}
          />
        </FormField>
        <FormField id="postalCode" label="Postal code" error={errors.postalCode}>
          <Input
            value={v.postalCode}
            onChange={(e) => set("postalCode", e.target.value)}
            autoComplete="postal-code"
            maxLength={7}
            disabled={restricted}
          />
        </FormField>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 font-display text-lg font-bold text-ink">The space</legend>
        <FormField id="type" label="Type" error={errors.type}>
          <NativeSelect
            value={v.type}
            onChange={(e) => set("type", e.target.value as typeof v.type)}
          >
            {TYPES.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="sizeBand" label="Approx. size" error={errors.sizeBand}>
          <NativeSelect
            value={v.sizeBand ?? ""}
            onChange={(e) => set("sizeBand", (e.target.value || null) as typeof v.sizeBand)}
          >
            <option value="">Not sure</option>
            {SIZE_BANDS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="bedrooms" label="Bedrooms" error={errors.bedrooms}>
          <Input
            type="number"
            min={0}
            max={20}
            value={String(v.bedrooms ?? "")}
            onChange={(e) => set("bedrooms", Number(e.target.value))}
          />
        </FormField>
        <FormField id="bathrooms" label="Bathrooms" error={errors.bathrooms}>
          <Input
            type="number"
            min={0}
            max={20}
            value={String(v.bathrooms ?? "")}
            onChange={(e) => set("bathrooms", Number(e.target.value))}
          />
        </FormField>
        <CheckboxField
          id="hasPets"
          label="Pets live here"
          checked={v.hasPets}
          onChange={(e) => set("hasPets", e.target.checked)}
          value={undefined}
          className="sm:col-span-2"
        />
        {v.hasPets && (
          <FormField
            id="petNotes"
            label="About your pets"
            hint="Names, where they'll be, anything to avoid."
            error={errors.petNotes}
            className="sm:col-span-2"
          >
            <Input value={v.petNotes ?? ""} onChange={(e) => set("petNotes", e.target.value)} />
          </FormField>
        )}
        <FormField
          id="parkingNotes"
          label="Parking (optional)"
          error={errors.parkingNotes}
          className="sm:col-span-2"
        >
          <Input
            value={v.parkingNotes ?? ""}
            onChange={(e) => set("parkingNotes", e.target.value)}
          />
        </FormField>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 font-display text-lg font-bold text-ink">Getting in</legend>
        <FormField
          id="entryMethod"
          label="How does the team get in?"
          error={errors.entryMethod}
          className="sm:col-span-2"
        >
          <NativeSelect
            value={v.entryMethod}
            onChange={(e) => set("entryMethod", e.target.value as typeof v.entryMethod)}
          >
            {ENTRY_METHODS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <SecretField
          id="accessCode"
          label="Door code / key location"
          saved={initial.hasAccessCode}
          value={v.accessCode}
          onChange={(x) => set("accessCode", x)}
        />
        <SecretField
          id="alarmCode"
          label="Alarm code"
          saved={initial.hasAlarmCode}
          value={v.alarmCode}
          onChange={(x) => set("alarmCode", x)}
        />
        <div className="sm:col-span-2">
          <SecretField
            id="accessNotes"
            label="Access instructions"
            saved={initial.hasAccessNotes}
            value={v.accessNotes}
            onChange={(x) => set("accessNotes", x)}
            multiline
          />
        </div>
        {(initial.hasAccessCode || initial.hasAlarmCode || initial.hasAccessNotes) && (
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            {initial.hasAccessCode && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => set("accessCode", v.accessCode === CLEAR ? "" : CLEAR)}
              >
                {v.accessCode === CLEAR ? "Keep door code" : "Remove door code"}
              </Button>
            )}
            {initial.hasAlarmCode && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => set("alarmCode", v.alarmCode === CLEAR ? "" : CLEAR)}
              >
                {v.alarmCode === CLEAR ? "Keep alarm code" : "Remove alarm code"}
              </Button>
            )}
            {initial.hasAccessNotes && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => set("accessNotes", v.accessNotes === CLEAR ? "" : CLEAR)}
              >
                {v.accessNotes === CLEAR ? "Keep instructions" : "Remove instructions"}
              </Button>
            )}
          </div>
        )}
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-1 font-display text-lg font-bold text-ink">Room preferences</legend>
        <p className="text-ink-2 sm:col-span-2">
          Tell your team how you like each room done — products to use or avoid, priorities.
        </p>
        {ROOMS.map((room) => (
          <FormField key={room} id={`room-${room}`} label={room}>
            <Input
              value={prefs[room] ?? ""}
              onChange={(e) => set("roomPreferences", { ...prefs, [room]: e.target.value })}
              maxLength={300}
            />
          </FormField>
        ))}
      </fieldset>

      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="self-start" disabled={pending}>
        {pending ? "Saving…" : "Save property"}
      </Button>
    </form>
  );
}
