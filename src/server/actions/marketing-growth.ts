"use server";

/**
 * Growth actions: referrals and gift cards (referrals.manage), segments + campaigns (cms.edit to
 * draft, marketing.send to send/sync).
 */
import { revalidatePath } from "next/cache";

import { requirePermission } from "@/server/auth/current-user";
import {
  cancelCampaign,
  duplicateCampaign,
  launchCampaign,
  saveCampaign,
  sendTestCampaign,
  type CampaignInput,
} from "@/server/services/marketing/campaigns";
import {
  deliverGiftCard,
  issueGiftCard,
  voidGiftCard,
} from "@/server/services/marketing/gift-cards";
import { approveReferral, rejectReferral } from "@/server/services/marketing/referrals";
import { deleteSegment, previewAudience, saveSegment } from "@/server/services/marketing/segments";
import { uuidArg as uuid } from "@/lib/validation/args";
import { logAudit } from "@/server/services/audit";

const done = <R extends { ok: boolean }>(r: R) => {
  if (r.ok) revalidatePath("/admin/marketing", "layout");
  return r;
};

export async function approveReferralAction(id: string, note: string) {
  return done(
    await approveReferral(
      await requirePermission("referrals.manage"),
      uuid(id),
      String(note ?? ""),
    ),
  );
}
export async function rejectReferralAction(id: string, note: string) {
  return done(
    await rejectReferral(await requirePermission("referrals.manage"), uuid(id), String(note ?? "")),
  );
}

export async function issueGiftCardAction(input: {
  amount: number;
  recipientName: string;
  recipientEmail: string;
  message?: string;
  reason: string;
}) {
  const user = await requirePermission("referrals.manage");
  return done(
    await issueGiftCard(user, {
      amountCents: Math.round(Number(input.amount) * 100),
      recipientName: String(input.recipientName ?? ""),
      recipientEmail: String(input.recipientEmail ?? ""),
      message: input.message,
      reason: String(input.reason ?? ""),
    }),
  );
}
export async function voidGiftCardAction(id: string, reason: string) {
  return done(
    await voidGiftCard(await requirePermission("referrals.manage"), uuid(id), String(reason ?? "")),
  );
}
export async function resendGiftCardAction(id: string) {
  const user = await requirePermission("referrals.manage");
  const sent = await deliverGiftCard(uuid(id), { resend: true }).catch(() => false);
  if (sent)
    await logAudit({
      actor: user,
      action: "UPDATE",
      entity: "GiftCard",
      entityId: uuid(id),
      reason: "Gift card email re-sent",
    });
  return sent
    ? { ok: true as const }
    : { ok: false as const, error: "Only active cards with a recipient email can be resent." };
}

export async function previewAudienceAction(rules: unknown) {
  await requirePermission("cms.view");
  return previewAudience(rules);
}
export async function saveSegmentAction(input: { id?: string; name: string; rules: unknown }) {
  return done(
    await saveSegment(await requirePermission("cms.edit"), {
      id: uuid(input.id) || undefined,
      name: String(input.name ?? ""),
      rules: input.rules,
    }),
  );
}
export async function deleteSegmentAction(id: string) {
  return done(await deleteSegment(await requirePermission("cms.edit"), uuid(id)));
}

export async function saveCampaignAction(input: CampaignInput) {
  return done(await saveCampaign(await requirePermission("cms.edit"), input));
}
export async function sendTestCampaignAction(id: string) {
  const user = await requirePermission("cms.edit");
  return sendTestCampaign({ id: user.id, email: user.email, name: user.name }, uuid(id));
}
export async function launchCampaignAction(id: string, at?: string) {
  const user = await requirePermission("marketing.send");
  return done(await launchCampaign(user, uuid(id), { at: at ? new Date(at) : null }));
}
export async function cancelCampaignAction(id: string) {
  return done(await cancelCampaign(await requirePermission("marketing.send"), uuid(id)));
}
export async function duplicateCampaignAction(id: string) {
  return done(await duplicateCampaign(await requirePermission("cms.edit"), uuid(id)));
}
