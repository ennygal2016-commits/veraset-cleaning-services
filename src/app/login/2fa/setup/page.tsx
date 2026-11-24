/* eslint-disable @next/next/no-img-element -- QR is a server-generated data: URL */
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/auth-shell";
import { MfaSetupForm, SignOutLink } from "@/components/auth/mfa-forms";
import { homeFor } from "@/server/auth/can";
import { getCurrentSession } from "@/server/auth/current-user";
import { getOrCreatePendingTotp } from "@/server/services/auth";

export const metadata: Metadata = {
  title: "Set up two-step verification",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

export default async function TwoFactorSetupPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const { callbackUrl } = await searchParams;
  const s = await getCurrentSession();
  if (!s) redirect("/login");
  if (s.state === "valid") redirect(homeFor(s.user));
  if (s.state === "mfa_verify") redirect("/login/2fa");

  const { qrDataUrl, manualKey } = await getOrCreatePendingTotp(s.user.id);

  return (
    <AuthShell
      title="Set up two-step verification"
      description={<p>Office accounts need a second step to sign in. It takes about a minute.</p>}
      panelEyebrow="Office security"
      panelTitle="Client access codes and payroll data stay behind a second step."
    >
      <ol className="flex flex-col gap-5 text-[15px] text-ink-2">
        <li className="flex flex-col gap-1">
          <span className="font-semibold text-ink">1. Install an authenticator app</span>
          Google Authenticator, Microsoft Authenticator, 1Password or Authy all work.
        </li>
        <li className="flex flex-col gap-3">
          <span className="font-semibold text-ink">2. Scan this QR code</span>
          <div className="flex flex-wrap items-center gap-5 rounded-card border border-line bg-surface p-4">
            <img
              src={qrDataUrl}
              alt="QR code for your authenticator app"
              width={160}
              height={160}
              className="rounded-lg"
            />
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-sm">Can&apos;t scan? Enter this key:</span>
              <code
                data-testid="totp-manual-key"
                className="font-mono text-base font-semibold break-all text-ink"
              >
                {manualKey}
              </code>
            </div>
          </div>
        </li>
        <li className="flex flex-col gap-1">
          <span className="font-semibold text-ink">3. Enter the code it shows</span>
        </li>
      </ol>
      <MfaSetupForm callbackUrl={callbackUrl} />
      <SignOutLink />
    </AuthShell>
  );
}
