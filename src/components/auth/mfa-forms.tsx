"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";

import { useHydrated } from "@/lib/use-hydrated";
import { mfaCodeSchema, type MfaCodeInput } from "@/lib/validation/auth";
import {
  confirmEnrolmentAction,
  logoutAction,
  regenerateBackupCodesAction,
  verifyMfaAction,
} from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { FormField, FormMessage } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

import { BackupCodes } from "./backup-codes";

type Submit = (
  values: MfaCodeInput,
) => Promise<{ error?: string; fieldErrors?: Record<string, string> } | void>;

function CodeForm({
  submit,
  callbackUrl,
  label,
  hint,
  cta,
  allowBackup,
}: {
  submit: Submit;
  callbackUrl?: string;
  label: string;
  hint?: string;
  cta: string;
  allowBackup?: boolean;
}) {
  const [error, setError] = React.useState<string | null>(null);
  const [useBackup, setUseBackup] = React.useState(false);
  const form = useForm<MfaCodeInput>({
    resolver: zodResolver(mfaCodeSchema),
    defaultValues: { callbackUrl },
  });
  const hydrated = useHydrated();

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    const res = await submit({ ...values, callbackUrl });
    if (res?.error) {
      setError(res.error);
      form.setValue("code", "");
      form.setFocus("code");
    } else if (res?.fieldErrors?.code) form.setError("code", { message: res.fieldErrors.code });
  });

  return (
    <form onSubmit={onSubmit} method="post" noValidate className="flex flex-col gap-5">
      {error && <FormMessage>{error}</FormMessage>}
      <FormField
        id="code"
        label={useBackup ? "Backup code" : label}
        hint={useBackup ? "Each backup code works once, e.g. k7m4-x9qp." : hint}
        error={form.formState.errors.code?.message}
      >
        <Input
          autoComplete="one-time-code"
          inputMode={useBackup ? "text" : "numeric"}
          autoFocus
          maxLength={useBackup ? 12 : 7}
          placeholder={useBackup ? "xxxx-xxxx" : "123456"}
          className="text-center font-mono text-2xl tracking-[0.3em]"
          {...form.register("code")}
        />
      </FormField>
      <Button type="submit" size="lg" disabled={!hydrated || form.formState.isSubmitting}>
        {form.formState.isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
        {cta}
      </Button>
      {allowBackup && (
        <button
          type="button"
          onClick={() => {
            setUseBackup((b) => !b);
            form.reset({ code: "", callbackUrl });
          }}
          className="mx-auto inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-green underline underline-offset-4"
        >
          {useBackup
            ? "Use a code from your authenticator app"
            : "Lost your phone? Use a backup code"}
        </button>
      )}
    </form>
  );
}

export function MfaVerifyForm({ callbackUrl }: { callbackUrl?: string }) {
  return (
    <div className="flex flex-col gap-4">
      <CodeForm
        submit={verifyMfaAction}
        callbackUrl={callbackUrl}
        label="6-digit code"
        hint="Open your authenticator app and enter the current code."
        cta="Verify"
        allowBackup
      />
      <SignOutLink />
    </div>
  );
}

export function MfaSetupForm({ callbackUrl }: { callbackUrl?: string }) {
  const router = useRouter();
  const [result, setResult] = React.useState<{ codes: string[]; next: string } | null>(null);

  if (result) {
    return (
      <div className="flex flex-col gap-5">
        <FormMessage tone="success">Two-step verification is on.</FormMessage>
        <div className="flex flex-col gap-1.5">
          <h2 className="font-display text-2xl font-bold">Save your backup codes</h2>
          <p className="text-[15px] text-ink-2">
            If you lose your phone, each code lets you sign in once. Store them somewhere safe — we
            can&apos;t show them again.
          </p>
        </div>
        <BackupCodes codes={result.codes} />
        <Button size="lg" onClick={() => router.push(result.next)}>
          I&apos;ve saved my codes — continue
        </Button>
      </div>
    );
  }

  return (
    <CodeForm
      callbackUrl={callbackUrl}
      label="Code from your app"
      hint="Enter the 6-digit code your app shows after scanning."
      cta="Turn on two-step verification"
      submit={async (values) => {
        const res = await confirmEnrolmentAction(values);
        if (res.backupCodes && res.next) setResult({ codes: res.backupCodes, next: res.next });
        return res;
      }}
    />
  );
}

export function RegenerateBackupCodesForm() {
  const [codes, setCodes] = React.useState<string[] | null>(null);
  if (codes) {
    return (
      <div className="flex flex-col gap-4">
        <FormMessage tone="success">
          New backup codes created. Your old codes no longer work.
        </FormMessage>
        <BackupCodes codes={codes} />
      </div>
    );
  }
  return (
    <CodeForm
      label="Current code from your app"
      hint="Confirm it's you to create a new set of 10 backup codes."
      cta="Create new backup codes"
      submit={async (values) => {
        const res = await regenerateBackupCodesAction(values);
        if (res.backupCodes) setCodes(res.backupCodes);
        return res;
      }}
    />
  );
}

export function SignOutLink() {
  return (
    <form action={logoutAction} className="text-center">
      <button
        type="submit"
        className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-ink-2 underline underline-offset-4 hover:text-ink"
      >
        Sign out and use a different account
      </button>
    </form>
  );
}
