"use client";

import * as React from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";

import { useHydrated } from "@/lib/use-hydrated";
import { loginSchema, type LoginInput } from "@/lib/validation/auth";
import { loginAction, requestMagicLinkAction } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { FormField, FormMessage } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

import { OrDivider } from "./auth-shell";

type Props = {
  callbackUrl?: string;
  notice?: { tone: "success" | "info" | "error"; text: string } | null;
  demoAccounts?: { label: string; email: string; password: string }[];
};

export function LoginForm({ callbackUrl, notice, demoAccounts }: Props) {
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<"password" | "magic" | null>(null);
  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { callbackUrl },
  }); // no defaults for typed fields: keeps text entered before hydration
  const hydrated = useHydrated();
  const { errors } = form.formState;

  const onPassword = form.handleSubmit(async (values) => {
    setError(null);
    setPending("password");
    try {
      const res = await loginAction({ ...values, callbackUrl });
      if (res?.error) {
        setError(res.error);
        form.setValue("password", "");
        form.setFocus("password");
      }
    } finally {
      setPending(null);
    }
  });

  const onMagicLink = async () => {
    setError(null);
    const ok = await form.trigger("email");
    if (!ok) return form.setFocus("email");
    setPending("magic");
    try {
      const res = await requestMagicLinkAction({ email: form.getValues("email"), callbackUrl });
      if (res?.error) setError(res.error);
      else if (res?.fieldErrors?.email) form.setError("email", { message: res.fieldErrors.email });
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {notice && <FormMessage tone={notice.tone}>{notice.text}</FormMessage>}
      {error && <FormMessage>{error}</FormMessage>}
      <form onSubmit={onPassword} method="post" noValidate className="flex flex-col gap-5">
        <FormField id="email" label="Email" error={errors.email?.message}>
          <Input
            type="email"
            autoComplete="username"
            inputMode="email"
            placeholder="you@example.com"
            {...form.register("email")}
          />
        </FormField>
        <FormField
          id="password"
          label="Password"
          error={errors.password?.message}
          labelAction={
            <Link
              href="/forgot-password"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-green underline underline-offset-4 hover:text-green-dark"
            >
              Forgot?
            </Link>
          }
        >
          <Input type="password" autoComplete="current-password" {...form.register("password")} />
        </FormField>
        <Button type="submit" size="lg" disabled={!hydrated || pending !== null}>
          {pending === "password" && <Loader2 className="animate-spin" aria-hidden />}
          Sign in
        </Button>
      </form>
      <OrDivider />
      <Button
        type="button"
        variant="secondary"
        size="lg"
        onClick={onMagicLink}
        disabled={!hydrated || pending !== null}
      >
        {pending === "magic" && <Loader2 className="animate-spin" aria-hidden />}
        Email me a sign-in link
      </Button>
      <p className="text-center text-[15px] text-ink-2">
        New here?{" "}
        <Link
          href="/book"
          className="font-semibold text-green underline underline-offset-4 hover:text-green-dark"
        >
          Book your first clean
        </Link>{" "}
        and we&apos;ll create your account.
      </p>
      {demoAccounts && demoAccounts.length > 0 && (
        <div
          className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-line pt-4 text-sm"
          aria-label="Development demo accounts"
        >
          <span className="text-ink-muted">Dev:</span>
          {demoAccounts.map((d) => (
            <button
              key={d.email}
              type="button"
              className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-green underline underline-offset-4"
              onClick={() => {
                form.setValue("email", d.email);
                form.setValue("password", d.password);
              }}
            >
              Demo: {d.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
