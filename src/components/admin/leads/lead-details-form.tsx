"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { updateLeadAction } from "@/server/actions/crm";

import { nativeSelectClass } from "./native-select";

type LeadFields = {
  id: string;
  firstName: string;
  lastName: string | null;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  city: string | null;
  postalCode: string | null;
  propertyType: string | null;
  sqft: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  estimatedValueCents: number | null;
  service?: { name: string } | null;
  frequency?: string | null;
};

const TYPES = [
  "HOUSE",
  "TOWNHOUSE",
  "CONDO",
  "APARTMENT",
  "OFFICE",
  "RETAIL",
  "CLINIC",
  "COMMERCIAL",
  "OTHER",
];
const nice = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

/** Contact + property details: read view with an inline edit form (the address is needed to send a quote). */
export function LeadDetailsForm({ lead, canEdit }: { lead: LeadFields; canEdit: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [pending, start] = React.useTransition();

  if (!editing) {
    const rows: [string, React.ReactNode][] = [
      ["Service", lead.service?.name ?? "—"],
      ["Frequency", lead.frequency ? nice(lead.frequency) : "—"],
      [
        "Property",
        [
          lead.propertyType && nice(lead.propertyType),
          lead.sqft && `${lead.sqft.toLocaleString("en-CA")} sq ft`,
          lead.bedrooms != null && `${lead.bedrooms} bed`,
          lead.bathrooms != null && `${lead.bathrooms} bath`,
        ]
          .filter(Boolean)
          .join(" · ") || "—",
      ],
      [
        "Address",
        [lead.addressLine1, lead.city, lead.postalCode].filter(Boolean).join(", ") || "—",
      ],
    ];
    return (
      <div className="flex flex-col gap-3">
        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-[15px]">
          {rows.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-ink-muted">{k}</dt>
              <dd className="text-ink">{v}</dd>
            </React.Fragment>
          ))}
        </dl>
        {canEdit && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="self-start"
            onClick={() => setEditing(true)}
          >
            Edit details
          </Button>
        )}
      </div>
    );
  }

  const field = (
    name: keyof LeadFields | "estimatedValue",
    label: string,
    opts: {
      type?: string;
      value?: string | number | null;
      className?: string;
      autoComplete?: string;
    } = {},
  ) => (
    <label
      className={`flex flex-col gap-1 text-sm font-semibold text-ink-2 ${opts.className ?? ""}`}
    >
      {label}
      <input
        name={name}
        type={opts.type ?? "text"}
        defaultValue={opts.value ?? ""}
        autoComplete={opts.autoComplete}
        aria-invalid={errors[name] ? true : undefined}
        className={nativeSelectClass}
      />
      {errors[name] && <span className="text-sm font-medium text-coral">{errors[name]}</span>}
    </label>
  );

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
        const num = (k: string) =>
          fd[k] === "" || fd[k] === undefined ? undefined : Number(fd[k]);
        start(async () => {
          const r = await updateLeadAction(lead.id, {
            ...fd,
            sqft: num("sqft"),
            bedrooms: num("bedrooms"),
            bathrooms: num("bathrooms"),
            estimatedValue: num("estimatedValue"),
          } as never);
          if (!r.ok) {
            setErrors("fieldErrors" in r && r.fieldErrors ? r.fieldErrors : {});
            toast.error(r.error);
            return;
          }
          setErrors({});
          setEditing(false);
          toast.success("Lead updated");
          router.refresh();
        });
      }}
    >
      {field("firstName", "First name", { value: lead.firstName })}
      {field("lastName", "Last name", { value: lead.lastName })}
      {field("companyName", "Company", { value: lead.companyName, className: "sm:col-span-2" })}
      {field("email", "Email", { type: "email", value: lead.email })}
      {field("phone", "Phone", { type: "tel", value: lead.phone })}
      {field("addressLine1", "Street address", {
        value: lead.addressLine1,
        className: "sm:col-span-2",
      })}
      {field("city", "City", { value: lead.city })}
      {field("postalCode", "Postal code", { value: lead.postalCode })}
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Property type
        <select
          name="propertyType"
          defaultValue={lead.propertyType ?? ""}
          className={nativeSelectClass}
        >
          <option value="">—</option>
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {nice(t)}
            </option>
          ))}
        </select>
      </label>
      {field("sqft", "Square feet", { type: "number", value: lead.sqft })}
      {field("bedrooms", "Bedrooms", { type: "number", value: lead.bedrooms })}
      {field("bathrooms", "Bathrooms", { type: "number", value: lead.bathrooms })}
      {field("estimatedValue", "Estimated value ($)", {
        type: "number",
        value: lead.estimatedValueCents != null ? lead.estimatedValueCents / 100 : null,
      })}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save details"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
