"use server";

/**
 * Staff app actions that need a connection (access codes, client contact, chat, team-lead
 * tools, push). Offline-capable actions (ticks, photos, check-in/out, on my way, issues) go
 * through the queue → /api/staff/sync instead.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requirePermission } from "@/server/auth/current-user";
import { requestContext } from "@/server/auth/request-context";
import { removeSubscription, saveSubscription } from "@/server/integrations/push";
import {
  contactClient,
  reassignTask,
  revealAccessForStaff,
} from "@/server/services/staff-app/field";
import {
  createAnnouncement,
  deleteAnnouncement,
  replyToStaff,
  sendToOffice,
  type announcementSchema,
} from "@/server/services/staff-app/messages";
import { setMyAvailability } from "@/server/services/staff-app/pay";
import { recordInspection } from "@/server/services/staff-app/team";
import { textArg } from "@/lib/validation/args";

const app = () => requirePermission("staffapp.access");

export async function revealAccessAction(jobId: string) {
  const user = await app();
  return revealAccessForStaff(user.id, String(jobId), await requestContext());
}

export async function contactClientAction(
  jobId: string,
  input: { mode: "call" } | { mode: "sms"; body: string },
) {
  const user = await app();
  return contactClient(user.id, String(jobId), input, await requestContext());
}

export async function reassignTaskAction(jobId: string, taskId: string, staffId: string | null) {
  const user = await app();
  const r = await reassignTask(
    user.id,
    String(jobId),
    String(taskId),
    staffId ? String(staffId) : null,
  );
  if (r.ok) revalidatePath(`/staff/jobs/${jobId}`);
  return r;
}

export async function recordInspectionAction(
  jobId: string,
  input: { results: { taskId: string; pass: boolean; note?: string }[]; notes?: string },
) {
  await app();
  const user = await requirePermission("quality.edit");
  const r = await recordInspection(user, String(jobId), input);
  if (r.ok) revalidatePath("/staff/team");
  return r;
}

export async function sendToOfficeAction(body: string) {
  const user = await app();
  const r = await sendToOffice(user.id, String(body ?? ""));
  if (r.ok) revalidatePath("/staff/messages");
  return r;
}

export async function setMyAvailabilityAction(
  blocks: { dayOfWeek: number; startMinute: number; endMinute: number }[],
) {
  const user = await app();
  const r = await setMyAvailability(user.id, blocks);
  if (r.ok) revalidatePath("/staff/pay");
  return r;
}

const subSchema = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

export async function pushSubscribeAction(sub: unknown) {
  const user = await app();
  const d = subSchema.safeParse(sub);
  if (!d.success) return { ok: false as const, error: "Invalid subscription." };
  await saveSubscription(user.id, d.data, (await requestContext()).userAgent);
  return { ok: true as const };
}

export async function pushUnsubscribeAction(endpoint: string) {
  const user = await app();
  await removeSubscription(user.id, textArg(endpoint, 1000));
  return { ok: true as const };
}

// ── Office side ──
export async function replyToStaffAction(staffId: string, body: string) {
  const user = await requirePermission("staff.edit");
  const r = await replyToStaff(user, String(staffId), String(body ?? ""));
  if (r.ok) revalidatePath("/admin/staff/messages", "layout");
  return r;
}

export async function createAnnouncementAction(input: z.input<typeof announcementSchema>) {
  const user = await requirePermission("staff.edit");
  const r = await createAnnouncement(user, input);
  if (r.ok) revalidatePath("/admin/staff/announcements");
  return r;
}

export async function deleteAnnouncementAction(id: string) {
  const user = await requirePermission("staff.edit");
  const r = await deleteAnnouncement(user, String(id));
  if (r.ok) revalidatePath("/admin/staff/announcements");
  return r;
}
