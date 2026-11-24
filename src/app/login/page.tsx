import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";
import { homeFor } from "@/server/auth/can";
import { getCurrentSession } from "@/server/auth/current-user";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

const NOTICES: Record<string, { tone: "success" | "info" | "error"; text: string }> = {
  timeout: {
    tone: "info",
    text: "You were signed out after 30 minutes of inactivity. Sign in again to continue.",
  },
  expired: { tone: "info", text: "Your session expired. Please sign in again." },
  reset: { tone: "success", text: "Password updated. Sign in with your new password." },
  signedOut: { tone: "success", text: "You're signed out." },
  Verification: {
    tone: "error",
    text: "That sign-in link has expired or was already used. Request a new one.",
  },
  AccessDenied: { tone: "error", text: "That sign-in link isn't valid for an active account." },
};

/** Seeded accounts — shown only in development to speed up testing. */
const DEMO = [
  { label: "Admin", email: "owner@brightnest.test" },
  { label: "Cleaner", email: "ana.popescu@brightnest.test" },
  { label: "Client", email: "priya.shah@example.com" },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const s = await getCurrentSession();
  if (s?.state === "valid") redirect(homeFor(s.user));
  if (s?.state === "mfa_verify") redirect("/login/2fa");
  if (s?.state === "mfa_setup") redirect("/login/2fa/setup");

  const key =
    params.reason ?? (params.reset ? "reset" : params.signedOut ? "signedOut" : params.error);
  const notice = key
    ? (NOTICES[key] ?? { tone: "error" as const, text: "Sign-in failed. Please try again." })
    : null;
  const demo =
    process.env.NODE_ENV === "development"
      ? DEMO.map((d) => ({ ...d, password: process.env.SEED_PASSWORD ?? "Brightnest-dev-2026!" }))
      : undefined;

  return (
    <AuthShell
      title="Welcome back"
      description={
        <p>
          Clients, cleaners and office staff all sign in here.
          <br className="max-sm:hidden" /> We&apos;ll take you to the right place.
        </p>
      }
    >
      <LoginForm callbackUrl={params.callbackUrl} notice={notice} demoAccounts={demo} />
    </AuthShell>
  );
}
