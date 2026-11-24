import type { Metadata } from "next";
import Link from "next/link";

import { AuthShell } from "@/components/auth/auth-shell";
import { ResetPasswordForm } from "@/components/auth/password-forms";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-field";
import { isResetTokenValid } from "@/server/services/auth";

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false },
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const valid = token ? await isResetTokenValid(token) : false;
  return (
    <AuthShell
      title="Choose a new password"
      description={valid ? <p>You&apos;ll be signed out on all other devices.</p> : null}
    >
      {valid && token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <>
          <FormMessage>This reset link has expired or was already used.</FormMessage>
          <Button asChild size="lg">
            <Link href="/forgot-password">Request a new link</Link>
          </Button>
        </>
      )}
    </AuthShell>
  );
}
