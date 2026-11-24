"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { CLIENT_STATUS, CLIENT_TYPE_LABEL } from "@/lib/client-labels";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { createClientAction, updateClientAction } from "@/server/actions/clients";

import { nativeSelectClass as sel } from "../leads/native-select";

export type ClientFormValues = {
  displayName: string;
  companyName: string;
  type: string;
  status: string;
  email: string;
  phone: string;
  billingLine1: string;
  billingLine2: string;
  billingCity: string;
  billingPostalCode: string;
  paymentTermsDays: number;
  consolidatedBilling: boolean;
  tags: string;
  notes: string;
};

export const EMPTY_CLIENT: ClientFormValues = {
  displayName: "",
  companyName: "",
  type: "RESIDENTIAL",
  status: "ACTIVE",
  email: "",
  phone: "",
  billingLine1: "",
  billingLine2: "",
  billingCity: "",
  billingPostalCode: "",
  paymentTermsDays: 0,
  consolidatedBilling: false,
  tags: "",
  notes: "",
};

function Field({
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

/** Create (no clientId) or edit a client. Blacklisting asks for a reason (audited). */
export function ClientForm({
  clientId,
  initial,
  onDone,
}: {
  clientId?: string;
  initial: ClientFormValues;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const [reason, setReason] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [pending, start] = React.useTransition();
  const set =
    (k: keyof ClientFormValues) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setV((s) => ({
        ...s,
        [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value,
      }));
  const blacklisting = v.status === "BLACKLISTED" && initial.status !== "BLACKLISTED";

  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const input = {
          ...v,
          paymentTermsDays: Number(v.paymentTermsDays) || 0,
          tags: v.tags
            .split(/[,|]/)
            .map((t) => t.trim())
            .filter(Boolean),
          statusReason: reason || undefined,
          type: v.type as "RESIDENTIAL",
          status: v.status as "ACTIVE",
        };
        start(async () => {
          const r = clientId
            ? await updateClientAction(clientId, input)
            : await createClientAction(input);
          if (!r.ok) {
            setErrors(r.fieldErrors ?? {});
            return void toast.error(r.error);
          }
          toast.success(clientId ? "Client updated" : "Client created");
          onDone?.();
          if (!clientId && "clientId" in r) router.push(`/admin/clients/${r.clientId}`);
          else router.refresh();
        });
      }}
    >
      <Field label="Client name" error={errors.displayName} className="sm:col-span-2">
        <input
          className={sel}
          value={v.displayName}
          onChange={set("displayName")}
          autoComplete="off"
        />
      </Field>
      <Field label="Type">
        <select className={sel} value={v.type} onChange={set("type")}>
          {Object.entries(CLIENT_TYPE_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Status">
        <select className={sel} value={v.status} onChange={set("status")}>
          {Object.entries(CLIENT_STATUS).map(([k, s]) => (
            <option key={k} value={k}>
              {s.label}
            </option>
          ))}
        </select>
      </Field>
      {blacklisting && (
        <Field
          label="Reason for blacklisting (recorded in the audit log)"
          error={errors.statusReason}
          className="sm:col-span-2"
        >
          <input className={sel} value={reason} onChange={(e) => setReason(e.target.value)} />
          <span className="text-xs font-normal text-ink-muted">
            Blacklisted clients can&apos;t book online. The office can still book them.
          </span>
        </Field>
      )}
      {v.type !== "RESIDENTIAL" && (
        <Field label="Company" error={errors.companyName} className="sm:col-span-2">
          <input className={sel} value={v.companyName} onChange={set("companyName")} />
        </Field>
      )}
      <Field label="Email" error={errors.email}>
        <input type="email" className={sel} value={v.email} onChange={set("email")} />
      </Field>
      <Field label="Phone" error={errors.phone}>
        <input type="tel" className={sel} value={v.phone} onChange={set("phone")} />
      </Field>
      <Field label="Billing address" error={errors.billingLine1} className="sm:col-span-2">
        <input
          className={sel}
          value={v.billingLine1}
          onChange={set("billingLine1")}
          autoComplete="off"
        />
      </Field>
      <Field label="Unit / suite">
        <input className={sel} value={v.billingLine2} onChange={set("billingLine2")} />
      </Field>
      <Field label="City">
        <input className={sel} value={v.billingCity} onChange={set("billingCity")} />
      </Field>
      <Field label="Postal code" error={errors.billingPostalCode}>
        <input className={sel} value={v.billingPostalCode} onChange={set("billingPostalCode")} />
      </Field>
      <Field label="Payment terms (days)">
        <input
          type="number"
          min={0}
          max={90}
          className={sel}
          value={v.paymentTermsDays}
          onChange={set("paymentTermsDays")}
        />
      </Field>
      {v.type !== "RESIDENTIAL" && (
        <label className="flex min-h-11 items-center gap-2 text-[15px] text-ink sm:col-span-2">
          <input
            type="checkbox"
            className="size-5 accent-green"
            checked={v.consolidatedBilling}
            onChange={set("consolidatedBilling")}
          />{" "}
          One consolidated invoice per month
        </label>
      )}
      <Field label="Tags (comma separated)" error={errors.tags} className="sm:col-span-2">
        <input
          className={sel}
          value={v.tags}
          onChange={set("tags")}
          placeholder="vip, key-holder"
        />
      </Field>
      <Field label="Notes" className="sm:col-span-2">
        <Textarea rows={3} value={v.notes} onChange={set("notes")} />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : clientId ? "Save changes" : "Create client"}
        </Button>
      </div>
    </form>
  );
}
