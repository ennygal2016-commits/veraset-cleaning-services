"use server";

/** Staff & HR, timesheets and payroll actions: permission gate + request context, then services. */
import { revalidatePath } from "next/cache";

import type { HiringStage } from "@prisma/client";

import { requestContext } from "@/server/auth/request-context";
import { requirePermission } from "@/server/auth/current-user";
import {
  addAdjustment,
  approveEntries,
  approvePeriod,
  decideEdit,
  reopenPeriod,
  requestEdit,
} from "@/server/services/payroll";
import { exportPeriod, type ExportFormat } from "@/server/services/payroll-export";
import {
  deleteDocument,
  moveApplicant,
  sendDocumentReminders,
  startOffboarding,
  toggleChecklist,
  uploadDocument,
  verifyDocument,
} from "@/server/services/staff/hr";
import {
  addPayRule,
  addStaffNote,
  revealSensitive,
  setAvailability,
  updateSensitive,
  updateStaff,
  type StaffInput,
} from "@/server/services/staff/profile";
import { checkIn, checkOut, decideTimeOff, requestTimeOff } from "@/server/services/staff/time";
import { uuidList } from "@/lib/validation/args";

const staffPath = (id?: string) => {
  revalidatePath("/admin/staff", "layout");
  if (id) revalidatePath(`/admin/staff/${id}`, "layout");
};
async function hr() {
  return { user: await requirePermission("staff.edit"), ctx: await requestContext() };
}
const done = <R extends { ok: boolean }>(r: R, id?: string) => {
  if (r.ok) staffPath(id);
  return r;
};

export async function updateStaffAction(id: string, input: StaffInput) {
  const { user, ctx } = await hr();
  return done(await updateStaff(user, String(id), input, ctx), String(id));
}
export async function updateSensitiveAction(id: string, input: { sin?: string; bank?: string }) {
  const { user, ctx } = await hr();
  return done(
    await updateSensitive(
      user,
      String(id),
      {
        sin: input.sin ? String(input.sin) : undefined,
        bank: input.bank ? String(input.bank) : undefined,
      },
      ctx,
    ),
    String(id),
  );
}
/** Reveal is logged; no revalidation (values are shown once, in place). */
export async function revealSensitiveAction(id: string) {
  const user = await requirePermission("staff.sensitive.reveal");
  return revealSensitive(user, String(id), await requestContext());
}
export async function setAvailabilityAction(
  id: string,
  blocks: { dayOfWeek: number; startMinute: number; endMinute: number }[],
) {
  const { user, ctx } = await hr();
  return done(await setAvailability(user, String(id), blocks, ctx), String(id));
}
export async function addPayRuleAction(
  id: string,
  input: {
    name: string;
    type: "HOURLY" | "PER_JOB" | "PERCENT_OF_JOB";
    rate: number;
    paidTravel: boolean;
    mileageRate: number;
    effectiveFrom: string;
  },
) {
  const { user, ctx } = await hr();
  return done(await addPayRule(user, String(id), input, ctx), String(id));
}
export async function addStaffNoteAction(
  id: string,
  kind: "NOTE" | "WARNING" | "COMMENDATION",
  body: string,
) {
  const { user, ctx } = await hr();
  return done(await addStaffNote(user, String(id), kind, String(body), ctx), String(id));
}
export async function uploadDocumentAction(id: string, fd: FormData) {
  const { user, ctx } = await hr();
  const f = fd.get("file");
  const file =
    f instanceof File && f.size
      ? { name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) }
      : null;
  const s = (k: string) => (typeof fd.get(k) === "string" ? String(fd.get(k)) : undefined);
  return done(
    await uploadDocument(
      user,
      String(id),
      {
        type: s("type") as "OTHER",
        name: s("name") ?? "",
        issuedOn: s("issuedOn"),
        expiresOn: s("expiresOn"),
      },
      file,
      ctx,
    ),
    String(id),
  );
}
export async function verifyDocumentAction(staffId: string, docId: string) {
  const { user, ctx } = await hr();
  return done(await verifyDocument(user, String(docId), ctx), String(staffId));
}
export async function deleteDocumentAction(staffId: string, docId: string) {
  const { user, ctx } = await hr();
  return done(await deleteDocument(user, String(docId), ctx), String(staffId));
}
export async function sendRemindersAction(docIds?: string[]) {
  const { user } = await hr();
  const sent = await sendDocumentReminders({
    force: { docIds: docIds === undefined ? undefined : uuidList(docIds), actorId: user.id },
  });
  staffPath();
  return { ok: true as const, sent };
}
export async function moveApplicantAction(staffId: string, stage: HiringStage, reason?: string) {
  const { user, ctx } = await hr();
  return done(
    await moveApplicant(user, String(staffId), stage, reason ? String(reason) : null, ctx),
    String(staffId),
  );
}
export async function toggleChecklistAction(staffId: string, itemId: string, isDone: boolean) {
  const { user, ctx } = await hr();
  return done(await toggleChecklist(user, String(itemId), Boolean(isDone), ctx), String(staffId));
}
export async function startOffboardingAction(staffId: string, lastDay: string, reason: string) {
  const { user, ctx } = await hr();
  return done(
    await startOffboarding(user, String(staffId), String(lastDay), String(reason ?? ""), ctx),
    String(staffId),
  );
}
export async function decideTimeOffAction(requestId: string, approve: boolean) {
  const { user, ctx } = await hr();
  const r = await decideTimeOff(user, String(requestId), Boolean(approve), ctx);
  if (r.ok) {
    staffPath();
    revalidatePath("/admin/schedule");
  }
  return r;
}

// ── Timesheets & payroll ──
async function sheets() {
  return { user: await requirePermission("timesheets.edit"), ctx: await requestContext() };
}
const tsDone = <R extends { ok: boolean }>(r: R) => {
  if (r.ok) revalidatePath("/admin/timesheets", "layout");
  return r;
};
export async function approveEntriesAction(periodId: string, staffId: string | null) {
  const { user, ctx } = await sheets();
  return tsDone(
    await approveEntries(user, String(periodId), staffId ? String(staffId) : null, ctx),
  );
}
export async function requestEditAction(
  entryId: string,
  input: { clockInAt: string; clockOutAt: string; breakMinutes: number; reason: string },
) {
  const { user, ctx } = await sheets();
  return tsDone(await requestEdit(user, String(entryId), input, ctx));
}
export async function decideEditAction(entryId: string, approve: boolean) {
  const { user, ctx } = await sheets();
  return tsDone(await decideEdit(user, String(entryId), Boolean(approve), ctx));
}
export async function addAdjustmentAction(
  periodId: string,
  input: {
    staffId: string;
    kind: "BONUS" | "REIMBURSEMENT" | "DEDUCTION";
    amount: number;
    note: string;
  },
) {
  const { user, ctx } = await sheets();
  return tsDone(await addAdjustment(user, String(periodId), input, ctx));
}
export async function approvePeriodAction(periodId: string) {
  const { user, ctx } = await sheets();
  return tsDone(await approvePeriod(user, String(periodId), ctx));
}
export async function reopenPeriodAction(periodId: string, reason: string) {
  const user = await requirePermission("payroll.export");
  return tsDone(
    await reopenPeriod(user, String(periodId), String(reason ?? ""), await requestContext()),
  );
}
export async function exportPeriodAction(periodId: string, format: ExportFormat) {
  const user = await requirePermission("payroll.export");
  return tsDone(
    await exportPeriod(
      user,
      String(periodId),
      format === "wagepoint" ? "wagepoint" : "generic",
      await requestContext(),
    ),
  );
}

// ── Staff app ──
export async function checkInAction(
  jobId: string,
  gps: { lat: number; lng: number } | null,
  reason?: string,
) {
  const user = await requirePermission("staffapp.access");
  const r = await checkIn(user.id, String(jobId), gps, { reason: reason ? String(reason) : null });
  if (r.ok) revalidatePath("/staff");
  return r;
}
export async function checkOutAction(
  jobId: string,
  gps: { lat: number; lng: number } | null,
  extras: {
    breakMinutes?: number;
    mileageKm?: number;
    travelMinutes?: number;
    photoSkipReason?: string;
  },
) {
  const user = await requirePermission("staffapp.access");
  const r = await checkOut(user.id, String(jobId), gps, {
    breakMinutes: Number(extras?.breakMinutes) || 0,
    mileageKm: Number(extras?.mileageKm) || 0,
    travelMinutes: Number(extras?.travelMinutes) || 0,
    photoSkipReason: extras?.photoSkipReason ? String(extras.photoSkipReason) : null,
  });
  if (r.ok) revalidatePath("/staff");
  return r;
}
export async function requestTimeOffAction(input: { start: string; end: string; reason?: string }) {
  const user = await requirePermission("staffapp.access");
  const r = await requestTimeOff(user.id, input);
  if (r.ok) revalidatePath("/staff/time-off");
  return r;
}
