import type { Metadata } from "next";
import Link from "next/link";
import { MailCheck } from "lucide-react";

import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Check your email", robots: { index: false } };

export default async function CheckEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email } = await searchParams;
  return (
    <AuthShell
      title="Check your email"
      description={
        <p>
          If {email ? <strong className="font-semibold text-ink">{email}</strong> : "that address"}{" "}
          has a Brightnest account, we&apos;ve sent a sign-in link. It works once and expires in 15
          minutes.
        </p>
      }
    >
      <div className="flex items-center gap-4 rounded-card border border-line bg-surface p-5">
        <span
          className="grid size-12 shrink-0 place-items-center rounded-2xl bg-green-tint text-green"
          aria-hidden
        >
          <MailCheck className="size-6" />
        </span>
        <p className="text-[15px] text-ink-2">
          Didn&apos;t get it? Check spam, or wait a minute before asking for another.
        </p>
      </div>
      <Button asChild variant="secondary" size="lg">
        <Link href="/login">Back to sign in</Link>
      </Button>
    </AuthShell>
  );
}
