/**
 * Booking emails: the confirmation goes through the notification engine (notify/job-events.ts); the
 * magic-link sign-in and abandoned-booking reminder are built here.
 */
import "server-only";

import { site } from "@/lib/site";
import { type EmailMessage } from "@/server/integrations/email";
import type { AbandonedReminder } from "@/server/jobs/queues";

import type { QuoteLine } from "./pricing-engine";

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

function layout(title: string, inner: string, cta?: { url: string; label: string }) {
  return `<!doctype html><html lang="en"><body style="margin:0;background:#F5F8F7;font-family:Inter,Arial,sans-serif;color:#0B2230">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;background:#FFFFFF;border-radius:20px;padding:32px"><tr><td>
<p style="font-size:20px;font-weight:700;margin:0 0 24px">${site.name}</p>
<h1 style="font-size:24px;margin:0 0 16px">${esc(title)}</h1>${inner}
${cta ? `<p style="margin:24px 0 0"><a href="${cta.url}" style="display:inline-block;background:#0E7C66;color:#FFFFFF;text-decoration:none;font-weight:600;padding:14px 26px;border-radius:999px">${esc(cta.label)}</a></p>` : ""}
<p style="font-size:13px;color:#5B6E7A;margin:24px 0 0">Questions? Call ${site.phone.display} or reply to this email.</p>
</td></tr></table></td></tr></table></body></html>`;
}

/** Collapse engine lines into the summary rows shown in the wizard and emails. */
export function summaryRows(lines: QuoteLine[]): { label: string; amountCents: number }[] {
  const base = lines
    .filter((l) => ["base", "rooms", "minimum"].includes(l.kind))
    .reduce((s, l) => s + l.amountCents, 0);
  const addOns = lines.filter((l) => l.kind === "addon");
  return [
    { label: "Base clean", amountCents: base },
    ...(addOns.length
      ? [
          {
            label: `Add-ons (${addOns.length})`,
            amountCents: addOns.reduce((s, l) => s + l.amountCents, 0),
          },
        ]
      : []),
    ...lines
      .filter((l) => ["surcharge", "discount", "promo"].includes(l.kind))
      .map((l) => ({ label: l.label, amountCents: l.amountCents })),
  ];
}

/** Booking confirmed → the notification engine (email with .ics + SMS, templates in Settings → Notifications). */
export async function sendBookingConfirmation(jobId: string): Promise<void> {
  // Loaded lazily: the sign-in link (also here) must not pull the engine (BullMQ, React email) into the auth path.
  await (await import("./notify/job-events")).notifyBookingConfirmed(jobId);
}

/** Account access without a password: the Auth.js email provider sends a one-time link. */
export async function sendSignInLink(email: string): Promise<void> {
  // Lazy: keeps Auth.js out of the worker's module graph (it only runs in request context).
  const { signIn } = await import("@/server/auth/auth");
  await signIn("nodemailer", { email, redirect: false, redirectTo: "/account" });
}

export function abandonedReminderEmail(r: AbandonedReminder): EmailMessage {
  const first = r.firstName ? `Hi ${esc(r.firstName)}, ` : "";
  const later = r.stage === "24h";
  return {
    to: r.email,
    tag: `booking-abandoned-${r.stage}`,
    subject: later ? "Still need a clean? Your price is saved" : "Finish booking your clean",
    html: layout(
      later ? "Your price is still saved" : "Pick up where you left off",
      `<p style="font-size:16px;line-height:1.6;color:#3C5260;margin:0">${first}you started booking a ${esc(r.serviceName.toLowerCase())} but didn't finish. Your details are saved — it takes about a minute to choose a time.</p>`,
      { url: r.resumeUrl, label: "Finish booking" },
    ),
    text: `${r.firstName ? `Hi ${r.firstName}, ` : ""}you started booking a ${r.serviceName.toLowerCase()} but didn't finish. Pick up where you left off: ${r.resumeUrl}\n\nNot interested? Ignore this email and we won't send more about this booking.`,
  };
}
