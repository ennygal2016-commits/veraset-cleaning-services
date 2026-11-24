"use server";

/** Portal billing, quotes, support, properties and profile actions. */
import { revalidatePath } from "next/cache";

import { requestContext } from "@/server/auth/request-context";
import type { FileInput } from "@/server/services/leads";
import {
  cardSetupIntent,
  confirmInvoicePayment,
  invoicePaymentIntent,
  removeCard,
  setAutoPay,
  setDefaultCard,
} from "@/server/services/portal/invoices";
import {
  changePassword,
  requestPrivacyAction,
  updateContact,
  updateNotificationPrefs,
  type NotificationPrefs,
} from "@/server/services/portal/profile";
import {
  saveProperty,
  setCleanerPreference,
  type PropertyInput,
} from "@/server/services/portal/properties";
import { acceptQuote } from "@/server/services/portal/quotes";
import { requirePortal } from "@/server/services/portal/scope";
import { createTicket, replyToTicket } from "@/server/services/portal/support";
import {
  boolArg,
  enumArg,
  optionalTextArg,
  providerIdArg,
  textArg,
  uuidArg,
  uuidList,
} from "@/lib/validation/args";
import { z } from "zod";

const prefsSchema = z.record(
  z.string().max(40),
  z.object({ email: z.boolean().optional(), sms: z.boolean().optional() }),
);

const refresh = () => revalidatePath("/account", "layout");

async function files(fd: FormData, key: string): Promise<FileInput[]> {
  const list = fd
    .getAll(key)
    .filter(
      (v): v is File => typeof v === "object" && v !== null && "arrayBuffer" in v && v.size > 0,
    );
  return Promise.all(
    list.map(async (f) => ({
      name: f.name,
      size: f.size,
      bytes: new Uint8Array(await f.arrayBuffer()),
    })),
  );
}
const str = (fd: FormData, k: string) =>
  typeof fd.get(k) === "string" ? (fd.get(k) as string) : "";

// ── Billing ──
export async function payInvoiceIntentAction(invoiceId: string) {
  return invoicePaymentIntent(await requirePortal(), uuidArg(invoiceId));
}
export async function confirmInvoicePaymentAction(invoiceId: string, paymentIntentId: string) {
  const r = await confirmInvoicePayment(
    await requirePortal(),
    uuidArg(invoiceId),
    providerIdArg(paymentIntentId, "pi"),
  );
  if (r.ok) refresh();
  return r;
}
export async function cardSetupIntentAction() {
  return cardSetupIntent(await requirePortal());
}
export async function setDefaultCardAction(pmId: string) {
  const r = await setDefaultCard(
    await requirePortal(),
    providerIdArg(pmId, "pm"),
    await requestContext(),
  );
  if (r.ok) refresh();
  return r;
}
export async function removeCardAction(pmId: string) {
  const r = await removeCard(
    await requirePortal(),
    providerIdArg(pmId, "pm"),
    await requestContext(),
  );
  if (r.ok) refresh();
  return r;
}
export async function autoPayAction(on: boolean) {
  const r = await setAutoPay(await requirePortal(), boolArg(on), await requestContext());
  if (r.ok) refresh();
  return r;
}

// ── Quotes ──
export async function acceptQuoteAction(
  quoteId: string,
  input: { name: string; agree: boolean; optionalLineIds?: string[] },
) {
  const optionalLineIds = uuidList(input?.optionalLineIds, 100);
  const r = await acceptQuote(
    await requirePortal(),
    uuidArg(quoteId),
    { name: textArg(input?.name, 120), agree: boolArg(input?.agree), optionalLineIds } as {
      name: string;
      agree: true;
      optionalLineIds: string[];
    },
    await requestContext(),
  );
  if (r.ok) refresh();
  return r;
}

// ── Support ──
export async function createTicketAction(fd: FormData) {
  // No revalidation: the client navigates straight to the new (dynamic) ticket page, and a
  // refresh here races that navigation.
  return createTicket(
    await requirePortal(),
    {
      type: str(fd, "type") as never,
      subject: str(fd, "subject"),
      body: str(fd, "body"),
      jobId: str(fd, "jobId"),
    },
    await files(fd, "photos"),
    await requestContext(),
  );
}
export async function replyTicketAction(ticketId: string, fd: FormData) {
  const r = await replyToTicket(
    await requirePortal(),
    uuidArg(ticketId),
    { body: str(fd, "body") },
    await files(fd, "photos"),
    await requestContext(),
  );
  if (r.ok) refresh();
  return r;
}

// ── Properties ──
export async function savePropertyAction(propertyId: string | null, input: PropertyInput) {
  const r = await saveProperty(
    await requirePortal(),
    propertyId ? uuidArg(propertyId) : null,
    input,
    await requestContext(),
  );
  if (r.ok) refresh();
  return r;
}
export async function cleanerPreferenceAction(
  propertyId: string,
  staffId: string,
  kind: "PREFERRED" | "BLOCKED" | null,
) {
  const r = await setCleanerPreference(
    await requirePortal(),
    uuidArg(propertyId),
    uuidArg(staffId),
    enumArg(kind, ["PREFERRED", "BLOCKED"]),
    await requestContext(),
  );
  if (r.ok) refresh();
  return r;
}

// ── Profile ──
export async function updateContactAction(input: {
  firstName: string;
  lastName: string;
  phone: string;
}) {
  const r = await updateContact(await requirePortal(), input, await requestContext());
  if (r.ok) refresh();
  return r;
}
export async function notificationPrefsAction(prefs: NotificationPrefs) {
  const parsed = prefsSchema.safeParse(prefs);
  if (!parsed.success) return { ok: false as const, error: "Invalid preferences." };
  const r = await updateNotificationPrefs(
    await requirePortal(),
    parsed.data,
    await requestContext(),
  );
  if (r.ok) refresh();
  return r;
}
export async function changePasswordAction(input: {
  current: string;
  next: string;
  confirm: string;
}) {
  return changePassword(await requirePortal(), input, await requestContext());
}
export async function privacyRequestAction(type: "EXPORT" | "DELETION", details?: string) {
  const r = await requestPrivacyAction(
    await requirePortal(),
    enumArg(type, ["EXPORT", "DELETION"]) ?? "EXPORT",
    optionalTextArg(details, 2000),
    await requestContext(),
  );
  refresh();
  return r;
}
