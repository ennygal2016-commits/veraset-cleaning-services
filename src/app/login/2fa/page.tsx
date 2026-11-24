import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/auth-shell";
import { MfaVerifyForm } from "@/components/auth/mfa-forms";
import { homeFor } from "@/server/auth/can";
import { getCurrentSession } from "@/server/auth/current-user";

export const metadata: Metadata = { title: "Two-step verification", robots: { index: false } };

export default async function TwoFactorPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const { callbackUrl } = await searchParams;
  const s = await getCurrentSession();
  if (!s) redirect("/login");
  if (s.state === "valid") redirect(homeFor(s.user));
  if (s.state === "mfa_setup") redirect("/login/2fa/setup");

  return (
    <AuthShell
      title="Two-step verification"
      description={
        <p>Enter the code from your authenticator app to finish signing in as {s.user.email}.</p>
      }
      panelEyebrow="Office security"
      panelTitle="Client access codes and payroll data stay behind a second step."
    >
      <MfaVerifyForm callbackUrl={callbackUrl} />
    </AuthShell>
  );
}
