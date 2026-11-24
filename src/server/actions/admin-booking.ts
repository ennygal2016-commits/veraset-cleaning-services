"use server";

import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { requestContext } from "@/server/auth/request-context";
import {
  adminQuote,
  adminSlots,
  clientBookingContext,
  createAdminBooking,
  type AdminBookingInput,
} from "@/server/services/admin-booking";
import { adminSearch } from "@/server/services/admin-search";
import { summaryRows } from "@/server/services/booking-notify";
import { getBookingCatalog } from "@/server/services/content/booking-catalog";
import { BookingError } from "@/server/services/pricing";
import { QuoteError } from "@/server/services/pricing-engine";
import { textArg, uuidArg } from "@/lib/validation/args";

const fail = (err: unknown) => {
  if (err instanceof BookingError || err instanceof QuoteError)
    return { ok: false as const, error: err.message };
  console.error("[admin-booking]", err);
  return { ok: false as const, error: "Something went wrong." };
};

export async function bookingSheetSetupAction() {
  const user = await requirePermission("jobs.edit", { api: true });
  return { catalog: await getBookingCatalog(), canOverride: can(user, "pricing.override") };
}

export async function findClientsAction(query: string) {
  const user = await requirePermission("jobs.edit", { api: true });
  const groups = await adminSearch(user, textArg(query, 100));
  return groups.find((g) => g.kind === "clients")?.hits ?? [];
}

export async function clientContextAction(clientId: string) {
  await requirePermission("jobs.edit", { api: true });
  return clientBookingContext(uuidArg(clientId));
}

type QuoteArgs = Parameters<typeof adminQuote>[0];

export async function adminQuoteAction(input: QuoteArgs) {
  await requirePermission("jobs.edit", { api: true });
  try {
    const { quote: q } = await adminQuote(input);
    return {
      ok: true as const,
      rows: summaryRows(q.lines),
      subtotalCents: q.subtotalCents,
      taxCents: q.taxCents,
      taxRateBps: q.taxRateBps,
      totalCents: q.totalCents,
      recurringTotalCents: q.recurringTotalCents,
      durationMinutes: q.durationMinutes,
      teamSize: q.teamSize,
      preTaxCents: q.totalCents - q.taxCents,
    };
  } catch (err) {
    return fail(err);
  }
}

export async function adminSlotsAction(input: QuoteArgs, from: string) {
  await requirePermission("jobs.edit", { api: true });
  try {
    const days = await adminSlots(
      input,
      /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : new Date().toISOString().slice(0, 10),
    );
    return {
      ok: true as const,
      days: days.map((d) => ({
        date: d.date,
        windows: d.slots.map((s) => ({ start: s.start.toISOString(), label: s.label })),
      })),
    };
  } catch (err) {
    return fail(err);
  }
}

export async function createAdminBookingAction(input: AdminBookingInput) {
  const user = await requirePermission("jobs.edit", { api: true });
  try {
    return await createAdminBooking(user, input, await requestContext());
  } catch (err) {
    return fail(err);
  }
}
