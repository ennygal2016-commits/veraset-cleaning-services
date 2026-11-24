import type { Metadata } from "next";

import { UnsubscribeForm } from "@/components/marketing/unsubscribe-form";
import { Logo } from "@/components/ui/logo";
import { maskEmail, verifyUnsubscribeToken } from "@/server/services/marketing/consent";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** CASL unsubscribe: no sign-in, one button. A GET never unsubscribes (link scanners would). */
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = verifyUnsubscribeToken(token);
  const contact = id
    ? await db.contact.findUnique({ where: { id }, select: { email: true } })
    : null;
  return (
    <main className="flex min-h-screen items-center justify-center bg-ground px-4 py-16">
      <div className="w-full max-w-md rounded-card bg-surface p-8 shadow-raised">
        <Logo />
        <h1 className="mt-8 font-display text-3xl font-bold tracking-tight text-ink">
          Unsubscribe from marketing email
        </h1>
        {contact?.email ? (
          <UnsubscribeForm token={token} email={maskEmail(contact.email)} />
        ) : (
          <p className="mt-4 text-ink-2">
            This link isn&apos;t valid. Reply to any of our emails with &quot;unsubscribe&quot; and
            we&apos;ll remove you right away.
          </p>
        )}
        <p className="mt-6 text-sm text-ink-muted">
          Booking confirmations, reminders and invoices are service messages and will still arrive.
        </p>
      </div>
    </main>
  );
}
