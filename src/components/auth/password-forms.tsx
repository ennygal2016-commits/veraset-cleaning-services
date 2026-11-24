"use client";

import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";

import { useHydrated } from "@/lib/use-hydrated";
import {
  forgotPasswordSchema,
  newPasswordSchema,
  type ForgotPasswordInput,
  type NewPasswordInput,
} from "@/lib/validation/auth";
import { forgotPasswordAction, resetPasswordAction } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { FormField, FormMessage } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

export function ForgotPasswordForm() {
  const [error, setError] = React.useState<string | null>(null);
  const form = useForm<ForgotPasswordInput>({ resolver: zodResolver(forgotPasswordSchema) });
  const hydrated = useHydrated();
  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    const res = await forgotPasswordAction(values);
    if (res?.error) setError(res.error);
  });
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="flex flex-col gap-5">
      {error && <FormMessage>{error}</FormMessage>}
      <FormField id="email" label="Email" error={form.formState.errors.email?.message}>
        <Input
          type="email"
          autoComplete="email"
          inputMode="email"
          autoFocus
          {...form.register("email")}
        />
      </FormField>
      <Button type="submit" size="lg" disabled={!hydrated || form.formState.isSubmitting}>
        {form.formState.isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
        Email me a reset link
      </Button>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [error, setError] = React.useState<string | null>(null);
  const form = useForm<NewPasswordInput>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { token },
  });
  const hydrated = useHydrated();
  const { errors } = form.formState;
  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    const res = await resetPasswordAction(values);
    if (res?.error) setError(res.error);
    for (const [field, message] of Object.entries(res?.fieldErrors ?? {}))
      form.setError(field as keyof NewPasswordInput, { message });
  });
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="flex flex-col gap-5">
      {error && <FormMessage>{error}</FormMessage>}
      <input type="hidden" {...form.register("token")} />
      <FormField
        id="password"
        label="New password"
        hint="At least 10 characters, mixing letters with numbers or symbols."
        error={errors.password?.message}
      >
        <Input
          type="password"
          autoComplete="new-password"
          autoFocus
          {...form.register("password")}
        />
      </FormField>
      <FormField id="confirm" label="Confirm new password" error={errors.confirm?.message}>
        <Input type="password" autoComplete="new-password" {...form.register("confirm")} />
      </FormField>
      <Button type="submit" size="lg" disabled={!hydrated || form.formState.isSubmitting}>
        {form.formState.isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
        Save new password
      </Button>
    </form>
  );
}
