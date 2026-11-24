/**
 * Delivery status from the providers: Postmark (Delivery, Bounce, SpamComplaint) and Twilio
 * (MessageStatus callbacks). Matched by Notification.providerMessageId; statuses only move forward
 * (a late "sent" never overwrites "delivered"; failures win over everything).
 */
import "server-only";

import type { NotificationStatus } from "@prisma/client";

import { db } from "@/server/db";

const RANK: Record<NotificationStatus, number> = {
  QUEUED: 0,
  SUPPRESSED: 0,
  SENT: 1,
  DELIVERED: 2,
  READ: 3,
  FAILED: 4,
  BOUNCED: 4,
};

async function advance(
  providerMessageId: string,
  to: NotificationStatus,
  at: Date,
  error?: string | null,
) {
  const rows = await db.notification.findMany({
    where: { providerMessageId },
    select: { id: true, status: true },
  });
  let changed = 0;
  for (const r of rows) {
    if (RANK[to] <= RANK[r.status]) continue;
    await db.notification.update({
      where: { id: r.id },
      data: {
        status: to,
        ...(to === "DELIVERED" ? { deliveredAt: at } : {}),
        ...(error ? { error: error.slice(0, 500) } : {}),
      },
    });
    changed++;
  }
  return changed;
}

export type PostmarkEvent = {
  RecordType?: string;
  MessageID?: string;
  DeliveredAt?: string;
  BouncedAt?: string;
  Type?: string;
  Description?: string;
  Details?: string;
  ReceivedAt?: string;
};

export async function postmarkEvent(e: PostmarkEvent) {
  if (!e.MessageID) return 0;
  switch (e.RecordType) {
    case "Delivery":
      return advance(e.MessageID, "DELIVERED", new Date(e.DeliveredAt ?? Date.now()));
    case "Bounce":
      return advance(
        e.MessageID,
        "BOUNCED",
        new Date(e.BouncedAt ?? Date.now()),
        [e.Type, e.Description].filter(Boolean).join(": ") || "Bounced",
      );
    case "SpamComplaint":
      return advance(e.MessageID, "BOUNCED", new Date(), "Marked as spam by the recipient");
    default:
      return 0;
  }
}

/** Twilio MessageStatus: queued/sending/sent/delivered/undelivered/failed. */
export async function twilioStatus(sid: string, status: string, errorCode?: string | null) {
  if (!sid) return 0;
  if (status === "delivered") return advance(sid, "DELIVERED", new Date());
  if (status === "undelivered")
    return advance(
      sid,
      "BOUNCED",
      new Date(),
      `Undelivered${errorCode ? ` (Twilio ${errorCode})` : ""}`,
    );
  if (status === "failed")
    return advance(sid, "FAILED", new Date(), `Failed${errorCode ? ` (Twilio ${errorCode})` : ""}`);
  return 0;
}
