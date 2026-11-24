"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { createLeadAction } from "@/server/actions/crm";

import { nativeSelectClass as sel } from "./native-select";

const SOURCES = [
  ["PHONE", "Phone call"],
  ["CHAT", "Chat"],
  ["REFERRAL", "Referral"],
  ["GOOGLE_LSA", "Google LSA"],
  ["FACEBOOK", "Facebook"],
  ["OTHER", "Other"],
] as const;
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

function F({
  name,
  label,
  type = "text",
  className = "",
  errors,
}: {
  name: string;
  label: string;
  type?: string;
  className?: string;
  errors: Record<string, string>;
}) {
  return (
    <label className={`flex flex-col gap-1 text-sm font-semibold text-ink-2 ${className}`}>
      {label}
      <input
        name={name}
        type={type}
        className={sel}
        aria-invalid={errors[name] ? true : undefined}
      />
      {errors[name] && <span className="text-sm font-medium text-coral">{errors[name]}</span>}
    </label>
  );
}

/** Manual lead entry (phone, chat, referral …). Phone leads count as already responded to. */
export function NewLeadSheet({ services }: { services: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [pending, start] = React.useTransition();
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button size="sm">
          <Plus aria-hidden /> New lead
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-[520px]">
        <SheetHeader className="px-6 pt-6">
          <SheetTitle className="font-display text-xl font-bold">New lead</SheetTitle>
          <SheetDescription>Add a lead from a call, chat or referral.</SheetDescription>
        </SheetHeader>
        <form
          className="grid gap-3 px-6 pb-8 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
            start(async () => {
              const r = await createLeadAction({
                ...fd,
                firstName: fd.firstName ?? "",
                estimatedValue: fd.estimatedValue ? Number(fd.estimatedValue) : undefined,
                propertyType: (fd.propertyType || undefined) as never,
                source: fd.source as "PHONE",
              });
              if (!r.ok) {
                setErrors(r.fieldErrors ?? {});
                return void toast.error(r.error);
              }
              setOpen(false);
              setErrors({});
              toast.success("Lead added");
              router.push(`/admin/leads?lead=${r.leadId}`, { scroll: false });
              router.refresh();
            });
          }}
        >
          <F errors={errors} name="firstName" label="First name" />
          <F errors={errors} name="lastName" label="Last name" />
          <F
            errors={errors}
            name="companyName"
            label="Company (commercial)"
            className="sm:col-span-2"
          />
          <F errors={errors} name="email" label="Email" type="email" />
          <F errors={errors} name="phone" label="Phone" type="tel" />
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Source
            <select name="source" className={sel} defaultValue="PHONE">
              {SOURCES.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Service
            <select name="serviceId" className={sel} defaultValue="">
              <option value="">Not sure yet</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Property type
            <select name="propertyType" className={sel} defaultValue="">
              <option value="">—</option>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t.charAt(0) + t.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          <F errors={errors} name="postalCode" label="Postal code" />
          <F errors={errors} name="estimatedValue" label="Estimated value ($)" type="number" />
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2 sm:col-span-2">
            Notes
            <Textarea name="message" rows={3} />
          </label>
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "Adding…" : "Add lead"}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
