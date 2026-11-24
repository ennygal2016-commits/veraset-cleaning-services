"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { removeContactAction, saveContactAction } from "@/server/actions/clients";

import { nativeSelectClass as sel } from "../leads/native-select";

export type ContactValues = {
  firstName: string;
  lastName: string;
  title: string;
  email: string;
  phone: string;
  isPrimary: boolean;
  isBilling: boolean;
  portal: "none" | "full" | "location";
  propertyIds: string[];
};
const EMPTY: ContactValues = {
  firstName: "",
  lastName: "",
  title: "",
  email: "",
  phone: "",
  isPrimary: false,
  isBilling: false,
  portal: "none",
  propertyIds: [],
};

/** Add / edit a contact: role, primary/billing flags, portal access toggle and assigned locations. */
export function ContactDialog({
  clientId,
  contactId,
  initial,
  locations,
}: {
  clientId: string;
  contactId?: string;
  initial?: ContactValues;
  locations: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState<ContactValues>(initial ?? EMPTY);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [pending, start] = React.useTransition();
  const set =
    (k: keyof ContactValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setV((s) => ({
        ...s,
        [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value,
      }));
  const F = (
    k: "firstName" | "lastName" | "title" | "email" | "phone",
    label: string,
    type = "text",
  ) => (
    <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
      {label}
      <input
        type={type}
        className={sel}
        value={v[k]}
        onChange={set(k)}
        aria-invalid={errors[k] ? true : undefined}
      />
      {errors[k] && <span className="text-sm font-medium text-coral">{errors[k]}</span>}
    </label>
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {contactId ? (
          <Button size="sm" variant="ghost" aria-label={`Edit ${initial?.firstName ?? "contact"}`}>
            <Pencil aria-hidden /> Edit
          </Button>
        ) : (
          <Button size="sm" variant="secondary">
            <UserPlus aria-hidden /> Add contact
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{contactId ? `Edit ${v.firstName}` : "Add a contact"}</DialogTitle>
          <DialogDescription>
            Portal access sends no email by itself — the contact signs in with a magic link to their
            email.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3 sm:grid-cols-2"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await saveContactAction(clientId, contactId ?? null, v);
              if (!r.ok) {
                setErrors(r.fieldErrors ?? {});
                return void toast.error(r.error);
              }
              toast.success(contactId ? "Contact saved" : "Contact added");
              setOpen(false);
              if (!contactId) setV(EMPTY);
              router.refresh();
            });
          }}
        >
          {F("firstName", "First name")}
          {F("lastName", "Last name")}
          {F("title", "Role / title")}
          {F("phone", "Phone", "tel")}
          <div className="sm:col-span-2">{F("email", "Email", "email")}</div>
          <label className="flex min-h-11 items-center gap-2 text-[15px]">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={v.isPrimary}
              onChange={set("isPrimary")}
            />{" "}
            Primary contact
          </label>
          <label className="flex min-h-11 items-center gap-2 text-[15px]">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={v.isBilling}
              onChange={set("isBilling")}
            />{" "}
            Receives invoices
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2 sm:col-span-2">
            Portal access
            <select className={sel} value={v.portal} onChange={set("portal")}>
              <option value="none">No access</option>
              <option value="full">Full access (all locations, invoices, quotes)</option>
              <option value="location">Assigned locations only</option>
            </select>
          </label>
          {locations.length > 0 && (
            <fieldset className="flex flex-col gap-1 sm:col-span-2">
              <legend className="mb-1 text-sm font-semibold text-ink-2">
                Assigned locations{v.portal === "location" ? " (what they can see)" : ""}
              </legend>
              {locations.map((l) => (
                <label key={l.id} className="flex min-h-11 items-center gap-2 text-[15px]">
                  <input
                    type="checkbox"
                    className="size-5 accent-green"
                    checked={v.propertyIds.includes(l.id)}
                    onChange={(e) =>
                      setV((s) => ({
                        ...s,
                        propertyIds: e.target.checked
                          ? [...s.propertyIds, l.id]
                          : s.propertyIds.filter((x) => x !== l.id),
                      }))
                    }
                  />
                  {l.label}
                </label>
              ))}
            </fieldset>
          )}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save contact"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RemoveContact({
  clientId,
  contactId,
  name,
}: {
  clientId: string;
  contactId: string;
  name: string;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={`Remove ${name}`}
      disabled={pending}
      onClick={() => {
        if (!window.confirm(`Remove ${name}? Their portal login is switched off.`)) return;
        start(async () => {
          const r = await removeContactAction(clientId, contactId);
          if (!r.ok) return void toast.error(r.error);
          toast.success("Contact removed");
          router.refresh();
        });
      }}
    >
      <Trash2 aria-hidden />
    </Button>
  );
}
