import type { Metadata } from "next";
import Link from "next/link";

import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "@/components/auth/password-forms";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-field";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false } };

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string; email?: string }>;
}) {
  const { sent, email } = await searchParams;
  return (
    <AuthShell
      title={sent ? "Check your email" : "Forgot your password?"}
      description={
        sent ? null : <p>Enter your email and we&apos;ll send you a link to choose a new one.</p>
      }
    >
      {sent ? (
        <>
          <FormMessage tone="success">
            If {email ?? "that address"} has an account, a reset link is on its way. It expires in
            60 minutes.
          </FormMessage>
          <Button asChild variant="secondary" size="lg">
            <Link href="/login">Back to sign in</Link>
          </Button>
        </>
      ) : (
        <>
          <ForgotPasswordForm />
          <Link
            href="/login"
            className="mx-auto inline-flex min-h-11 items-center text-sm font-semibold text-green underline underline-offset-4"
          >
            Back to sign in
          </Link>
        </>
      )}
    </AuthShell>
  );
}
