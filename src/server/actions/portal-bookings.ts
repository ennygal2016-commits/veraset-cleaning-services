"use server";

/** Portal booking, plan, rating and location actions. Scope comes from the session, never the client. */
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { requestContext } from "@/server/auth/request-context";
import {
  cancelBooking,
  changeQuote,
  rescheduleBooking,
  rescheduleOptions,
  updateJobNotes,
} from "@/server/services/portal/bookings";
import { changePlanFrequency, pausePlan, resumePlan } from "@/server/services/portal/plans";
import {
  submitRating,
  type RatingInput,
  type RatingResult,
} from "@/server/services/portal/ratings";
import { LOCATION_COOKIE, requirePortal } from "@/server/services/portal/scope";
import {
  enumArg,
  instantArg,
  intArg,
  optionalTextArg,
  textArg,
  uuidArg,
  ymdArg,
} from "@/lib/validation/args";

const done = () => revalidatePath("/account", "layout");

export async function changeTermsAction(jobId: string) {
  const scope = await requirePortal();
  const q = await changeQuote(scope, uuidArg(jobId));
  if (!q) return { ok: false as const, error: "Booking not found." };
  return {
    ok: true as const,
    allowed: q.allowed,
    feeCents: q.feeCents,
    insideWindow: q.insideWindow,
    freeUntil: q.freeUntil.toISOString(),
  };
}

export async function rescheduleOptionsAction(jobId: string, from: string) {
  const scope = await requirePortal();
  const days = await rescheduleOptions(
    scope,
    uuidArg(jobId),
    ymdArg(from) ?? new Date().toISOString().slice(0, 10),
  );
  if (!days) return { ok: false as const, error: "Please call us to reschedule this visit." };
  return {
    ok: true as const,
    days: days.map((d) => ({
      date: d.date,
      windows: d.slots.map((s) => ({ start: s.start.toISOString(), label: s.label })),
    })),
  };
}

export async function rescheduleAction(jobId: string, startIso: string, expectedFeeCents: number) {
  const scope = await requirePortal();
  const start = instantArg(startIso);
  if (!start) return { ok: false as const, error: "Pick an arrival window." };
  const r = await rescheduleBooking(
    scope,
    uuidArg(jobId),
    start,
    intArg(expectedFeeCents, 0) ?? -1,
    await requestContext(),
  );
  if (r.ok) done();
  return r;
}

export async function cancelAction(
  jobId: string,
  kind: "cancel" | "skip",
  expectedFeeCents: number,
  reason?: string,
) {
  const scope = await requirePortal();
  const r = await cancelBooking(
    scope,
    uuidArg(jobId),
    intArg(expectedFeeCents, 0) ?? -1,
    enumArg(kind, ["cancel", "skip"]) ?? "cancel",
    optionalTextArg(reason, 500),
    await requestContext(),
  );
  if (r.ok) done();
  return r;
}

export async function notesAction(jobId: string, notes: string) {
  const scope = await requirePortal();
  const r = await updateJobNotes(
    scope,
    uuidArg(jobId),
    textArg(notes, 2000),
    await requestContext(),
  );
  if (r.ok) done();
  return r;
}

export async function pausePlanAction(planId: string, resumeOn: string) {
  const scope = await requirePortal();
  const r = await pausePlan(scope, uuidArg(planId), ymdArg(resumeOn) ?? "", await requestContext());
  if (r.ok) done();
  return r.ok ? { ok: true as const, skipped: r.skipped, kept: r.kept.length } : r;
}

export async function resumePlanAction(planId: string) {
  const scope = await requirePortal();
  const r = await resumePlan(scope, uuidArg(planId), await requestContext());
  if (r.ok) done();
  return r;
}

export async function changeFrequencyAction(
  planId: string,
  frequency: "WEEKLY" | "BIWEEKLY" | "EVERY_4_WEEKS",
) {
  const scope = await requirePortal();
  const freq = enumArg(frequency, ["WEEKLY", "BIWEEKLY", "EVERY_4_WEEKS"]);
  if (!freq) return { ok: false as const, error: "Choose how often." };
  const r = await changePlanFrequency(scope, uuidArg(planId), freq, await requestContext());
  if (r.ok) done();
  return r;
}

export async function rateAction(jobId: string, input: RatingInput): Promise<RatingResult> {
  const scope = await requirePortal();
  // No revalidation here: it would re-render the page and replace the in-form confirmation
  // (ticket number / Google review link). The page renders the rated state on next visit.
  return submitRating(scope, uuidArg(jobId), input, await requestContext());
}

/** Location switcher (multi-location accounts). Only the client's own locations are accepted. */
export async function setLocationAction(propertyId: string | null) {
  const scope = await requirePortal();
  const jar = await cookies();
  const id = uuidArg(propertyId);
  if (id && scope.propertyIds.includes(id)) {
    jar.set(LOCATION_COOKIE, id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/account",
      maxAge: 180 * 86_400,
    });
  } else {
    jar.delete({ name: LOCATION_COOKIE, path: "/account" });
  }
  done();
}
