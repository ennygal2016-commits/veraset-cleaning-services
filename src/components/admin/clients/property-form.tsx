"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { ENTRY_LABEL, PROPERTY_TYPE_LABEL } from "@/lib/client-labels";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { savePropertyAction } from "@/server/actions/clients";

import { nativeSelectClass as sel } from "../leads/native-select";

export type PropertyValues = {
  label: string;
  line1: string;
  line2: string;
  city: string;
  postalCode: string;
  type: string;
  sqft: string;
  bedrooms: string;
  bathrooms: string;
  hasPets: boolean;
  petNotes: string;
  parkingNotes: string;
  hazards: string;
  entryMethod: string;
  checklistTemplateId: string;
  billingContactId: string;
  has: { accessCode: boolean; alarmCode: boolean; accessNotes: boolean };
};
const EMPTY: PropertyValues = {
  label: "",
  line1: "",
  line2: "",
  city: "",
  postalCode: "",
  type: "HOUSE",
  sqft: "",
  bedrooms: "0",
  bathrooms: "0",
  hasPets: false,
  petNotes: "",
  parkingNotes: "",
  hazards: "",
  entryMethod: "HOME",
  checklistTemplateId: "",
  billingContactId: "",
  has: { accessCode: false, alarmCode: false, accessNotes: false },
};

function F({
  label,
  error,
  children,
  className = "",
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`flex flex-col gap-1 text-sm font-semibold text-ink-2 ${className}`}>
      {label}
      {children}
      {error && <span className="text-sm font-medium text-coral">{error}</span>}
    </label>
  );
}

/** Add / edit a property (location). Access codes are write-only: blank keeps, "Remove" clears. */
export function PropertyDialog({
  clientId,
  propertyId,
  initial,
  templates,
  contacts,
  commercial,
}: {
  clientId: string;
  propertyId?: string;
  initial?: PropertyValues;
  templates: { id: string; name: string }[];
  contacts: { id: string; name: string }[];
  commercial: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState<PropertyValues>(initial ?? EMPTY);
  const [codes, setCodes] = React.useState({ accessCode: "", alarmCode: "", accessNotes: "" });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [pending, start] = React.useTransition();
  const set =
    (k: keyof PropertyValues) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setV((s) => ({
        ...s,
        [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value,
      }));
  const codeField = (k: keyof typeof codes, label: string, multiline = false) => (
    <F label={label} className={multiline ? "sm:col-span-2" : ""}>
      {multiline ? (
        <Textarea
          rows={2}
          value={codes[k]}
          onChange={(e) => setCodes({ ...codes, [k]: e.target.value })}
          placeholder={v.has[k] ? "Stored — leave blank to keep" : ""}
          autoComplete="off"
        />
      ) : (
        <input
          className={sel}
          value={codes[k]}
          onChange={(e) => setCodes({ ...codes, [k]: e.target.value })}
          placeholder={v.has[k] ? "Stored — leave blank to keep" : ""}
          autoComplete="off"
        />
      )}
      {v.has[k] && (
        <button
          type="button"
          className="self-start text-xs font-semibold text-coral underline"
          onClick={() => setCodes({ ...codes, [k]: "__clear__" })}
        >
          {codes[k] === "__clear__" ? "Will be removed" : "Remove stored value"}
        </button>
      )}
    </F>
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {propertyId ? (
          <Button size="sm" variant="ghost">
            <Pencil aria-hidden /> Edit
          </Button>
        ) : (
          <Button size="sm" variant="secondary">
            <Plus aria-hidden /> Add {commercial ? "location" : "property"}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {propertyId
              ? `Edit ${v.label || v.line1}`
              : `Add ${commercial ? "a location" : "a property"}`}
          </DialogTitle>
          <DialogDescription>
            Access details are encrypted and only shown via a logged reveal.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3 sm:grid-cols-2"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const rest = Object.fromEntries(Object.entries(v).filter(([k]) => k !== "has")) as Omit<
              PropertyValues,
              "has"
            >;
            start(async () => {
              const r = await savePropertyAction(clientId, propertyId ?? null, {
                ...rest,
                type: rest.type as "HOUSE",
                entryMethod: rest.entryMethod as "HOME",
                sqft: rest.sqft ? Number(rest.sqft) : undefined,
                bedrooms: Number(rest.bedrooms) || 0,
                bathrooms: Number(rest.bathrooms) || 0,
                ...codes,
              });
              if (!r.ok) {
                setErrors(r.fieldErrors ?? {});
                return void toast.error(r.error);
              }
              toast.success(propertyId ? "Property saved" : "Property added");
              setOpen(false);
              setCodes({ accessCode: "", alarmCode: "", accessNotes: "" });
              router.refresh();
            });
          }}
        >
          <F label={commercial ? "Location name" : "Label"} className="sm:col-span-2">
            <input
              className={sel}
              value={v.label}
              onChange={set("label")}
              placeholder={commercial ? "e.g. Head office" : "e.g. Home"}
            />
          </F>
          <F label="Street address" error={errors.line1} className="sm:col-span-2">
            <input className={sel} value={v.line1} onChange={set("line1")} />
          </F>
          <F label="Unit / suite">
            <input className={sel} value={v.line2} onChange={set("line2")} />
          </F>
          <F label="City" error={errors.city}>
            <input className={sel} value={v.city} onChange={set("city")} />
          </F>
          <F label="Postal code" error={errors.postalCode}>
            <input className={sel} value={v.postalCode} onChange={set("postalCode")} />
          </F>
          <F label="Type">
            <select className={sel} value={v.type} onChange={set("type")}>
              {Object.entries(PROPERTY_TYPE_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </F>
          <F label="Square feet">
            <input type="number" className={sel} value={v.sqft} onChange={set("sqft")} />
          </F>
          <div className="grid grid-cols-2 gap-3">
            <F label="Bedrooms">
              <input
                type="number"
                min={0}
                className={sel}
                value={v.bedrooms}
                onChange={set("bedrooms")}
              />
            </F>
            <F label="Bathrooms">
              <input
                type="number"
                min={0}
                className={sel}
                value={v.bathrooms}
                onChange={set("bathrooms")}
              />
            </F>
          </div>
          <F label="Entry">
            <select className={sel} value={v.entryMethod} onChange={set("entryMethod")}>
              {Object.entries(ENTRY_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </F>
          {codeField("accessCode", "Door / lockbox code")}
          {codeField("alarmCode", "Alarm code")}
          {codeField("accessNotes", "Access notes", true)}
          <label className="flex min-h-11 items-center gap-2 text-[15px] sm:col-span-2">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={v.hasPets}
              onChange={set("hasPets")}
            />{" "}
            Pets in the home
          </label>
          {v.hasPets && (
            <F label="Pet notes" className="sm:col-span-2">
              <input className={sel} value={v.petNotes} onChange={set("petNotes")} />
            </F>
          )}
          <F label="Parking" className="sm:col-span-2">
            <input className={sel} value={v.parkingNotes} onChange={set("parkingNotes")} />
          </F>
          <F label="Hazards" className="sm:col-span-2">
            <input className={sel} value={v.hazards} onChange={set("hazards")} />
          </F>
          <F label="Checklist template">
            <select
              className={sel}
              value={v.checklistTemplateId}
              onChange={set("checklistTemplateId")}
            >
              <option value="">Service default</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </F>
          {commercial && (
            <F label="Billing contact">
              <select className={sel} value={v.billingContactId} onChange={set("billingContactId")}>
                <option value="">Client&apos;s billing contact</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </F>
          )}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
