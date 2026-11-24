"use client";

import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  changePasswordAction,
  notificationPrefsAction,
  privacyRequestAction,
  updateContactAction,
} from "@/server/actions/portal-account";

type Errors = Record<string, string>;
const errorsOf = (r: { ok: boolean } & ({ fieldErrors?: Errors } | object)) =>
  "fieldErrors" in r && r.fieldErrors ? r.fieldErrors : {};

export function ContactForm({
  initial,
  email,
}: {
  initial: { firstName: string; lastName: string; phone: string };
  email: string;
}) {
  const [v, setV] = React.useState(initial);
  const [errors, setErrors] = React.useState<Errors>({});
  const [pending, start] = React.useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await updateContactAction(v);
      setErrors(errorsOf(r));
      if (r.ok) toast.success("Contact details saved.");
    });
  };
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
      <FormField id="firstName" label="First name" error={errors.firstName}>
        <Input
          value={v.firstName}
          onChange={(e) => setV({ ...v, firstName: e.target.value })}
          autoComplete="given-name"
        />
      </FormField>
      <FormField id="lastName" label="Last name" error={errors.lastName}>
        <Input
          value={v.lastName}
          onChange={(e) => setV({ ...v, lastName: e.target.value })}
          autoComplete="family-name"
        />
      </FormField>
      <FormField id="phone" label="Mobile phone" error={errors.phone}>
        <Input
          type="tel"
          value={v.phone}
          onChange={(e) => setV({ ...v, phone: e.target.value })}
          autoComplete="tel-national"
        />
      </FormField>
      <FormField
        id="email"
        label="Email"
        hint="To change your sign-in email, contact us so we can verify it's you."
      >
        <Input value={email} readOnly disabled />
      </FormField>
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? "Saving…" : "Save details"}
      </Button>
    </form>
  );
}

type Row = { key: string; label: string; channels: readonly ("email" | "sms")[] };
export function NotificationForm({
  matrix,
  initial,
}: {
  matrix: readonly Row[];
  initial: Record<string, Partial<Record<"email" | "sms", boolean>>>;
}) {
  const [prefs, setPrefs] = React.useState(initial);
  const [pending, start] = React.useTransition();
  const toggle = (key: string, c: "email" | "sms") =>
    setPrefs((p) => ({ ...p, [key]: { ...p[key], [c]: !p[key]?.[c] } }));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await notificationPrefsAction(prefs);
      if (r.ok) toast.success("Notification preferences saved.");
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <table className="w-full text-left text-[15px]">
        <thead className="text-xs tracking-[0.08em] text-ink-muted uppercase">
          <tr>
            <th scope="col" className="py-2">
              Notification
            </th>
            <th scope="col" className="w-20 text-center">
              Email
            </th>
            <th scope="col" className="w-20 text-center">
              Text
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {matrix.map((row) => (
            <tr key={row.key}>
              <th scope="row" className="py-3 font-medium text-ink">
                {row.label}
              </th>
              {(["email", "sms"] as const).map((c) => (
                <td key={c} className="text-center">
                  {row.channels.includes(c) ? (
                    <input
                      type="checkbox"
                      checked={Boolean(prefs[row.key]?.[c])}
                      onChange={() => toggle(row.key, c)}
                      aria-label={`${row.label} by ${c === "sms" ? "text" : "email"}`}
                      className="size-5 cursor-pointer accent-green"
                    />
                  ) : (
                    <span className="text-ink-muted" aria-label="Not available">
                      –
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm text-ink-muted">
        Booking confirmations and receipts for payments you make are always sent. You can
        unsubscribe from offers at any time.
      </p>
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? "Saving…" : "Save preferences"}
      </Button>
    </form>
  );
}

export function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const [v, setV] = React.useState({ current: "", next: "", confirm: "" });
  const [errors, setErrors] = React.useState<Errors>({});
  const [pending, start] = React.useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await changePasswordAction(v);
      setErrors(errorsOf(r));
      if (r.ok) {
        setV({ current: "", next: "", confirm: "" });
        toast.success(
          hasPassword ? "Password changed." : "Password set. You can now sign in with it.",
        );
      }
    });
  };
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-3" noValidate>
      {hasPassword && (
        <FormField id="current" label="Current password" error={errors.current}>
          <Input
            type="password"
            autoComplete="current-password"
            value={v.current}
            onChange={(e) => setV({ ...v, current: e.target.value })}
          />
        </FormField>
      )}
      <FormField id="next" label="New password" hint="At least 12 characters." error={errors.next}>
        <Input
          type="password"
          autoComplete="new-password"
          value={v.next}
          onChange={(e) => setV({ ...v, next: e.target.value })}
        />
      </FormField>
      <FormField id="confirm" label="Confirm new password" error={errors.confirm}>
        <Input
          type="password"
          autoComplete="new-password"
          value={v.confirm}
          onChange={(e) => setV({ ...v, confirm: e.target.value })}
        />
      </FormField>
      <Button type="submit" className="self-start sm:col-span-3" disabled={pending}>
        {pending ? "Saving…" : hasPassword ? "Change password" : "Set a password"}
      </Button>
    </form>
  );
}

export function PrivacyRequests({
  open,
}: {
  open: { type: string; number: number; status: string }[];
}) {
  const [details, setDetails] = React.useState("");
  const [pending, start] = React.useTransition();
  const has = (t: string) =>
    open.find((r) => r.type === t && ["OPEN", "IN_PROGRESS"].includes(r.status));
  const ask = (type: "EXPORT" | "DELETION") => {
    if (
      type === "DELETION" &&
      !confirm(
        "Request deletion of your account and personal information? We'll confirm by email before anything is deleted.",
      )
    )
      return;
    start(async () => {
      const r = await privacyRequestAction(type, details);
      if (r.ok) toast.success(`Request P-${r.number} received. We'll respond within 30 days.`);
    });
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-2">
        Under PIPEDA you can ask for a copy of the personal information we hold, or ask us to delete
        it. We respond within 30 days; records we must keep by law (e.g. invoices for 7 years) are
        retained.
      </p>
      <label className="flex flex-col gap-2 font-semibold text-ink">
        Anything we should know? (optional)
        <Textarea
          rows={2}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          maxLength={1000}
        />
      </label>
      <div className="flex flex-wrap gap-3">
        <Button
          variant="secondary"
          disabled={pending || Boolean(has("EXPORT"))}
          onClick={() => ask("EXPORT")}
        >
          {has("EXPORT") ? `Export requested (P-${has("EXPORT")!.number})` : "Request my data"}
        </Button>
        <Button
          variant="destructive"
          disabled={pending || Boolean(has("DELETION"))}
          onClick={() => ask("DELETION")}
        >
          {has("DELETION")
            ? `Deletion requested (P-${has("DELETION")!.number})`
            : "Request account deletion"}
        </Button>
      </div>
    </div>
  );
}
