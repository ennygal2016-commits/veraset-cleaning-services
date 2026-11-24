/** Worker handlers for booking notifications (registered in src/worker/index.ts). */
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { releaseHold } from "@/server/services/booking-finalize";
import { abandonedReminderEmail } from "@/server/services/booking-notify";
import { sendTaskReminder } from "@/server/services/crm/task-reminders";

import type { AbandonedReminder, NotificationJobs } from "./queues";

/** Skips if a booking was made with this key, or by this email since the reminder was queued. */
export async function sendAbandonedReminder(
  r: AbandonedReminder,
  queuedAt: Date,
): Promise<"sent" | "skipped"> {
  const booked = await db.job.findFirst({
    where: {
      OR: [{ bookingKey: r.key }, { client: { email: r.email }, createdAt: { gte: queuedAt } }],
      status: { not: "CANCELLED" },
    },
    select: { id: true },
  });
  if (booked) return "skipped";
  await sendEmail(abandonedReminderEmail(r));
  return "sent";
}

export async function handleNotificationJob<N extends keyof NotificationJobs>(
  name: N,
  data: NotificationJobs[N],
  queuedAt: Date,
) {
  switch (name) {
    case "booking.abandoned":
      return sendAbandonedReminder(data as AbandonedReminder, queuedAt);
    case "booking.release-hold":
      return releaseHold((data as NotificationJobs["booking.release-hold"]).jobId);
    case "task.reminder":
      return sendTaskReminder(data as NotificationJobs["task.reminder"]);
    case "invoice.dunning": {
      const { remindInvoice } = await import("@/server/services/billing/dunning");
      return (await remindInvoice((data as NotificationJobs["invoice.dunning"]).invoiceId)).outcome;
    }
    case "invoice.for-job": {
      const { billJob } = await import("@/server/services/billing/invoices");
      return (
        await billJob((data as NotificationJobs["invoice.for-job"]).jobId, { actor: "worker" })
      ).status;
    }
    case "notify.deliver": {
      const { deliver } = await import("@/server/services/notify/engine");
      return deliver((data as NotificationJobs["notify.deliver"]).notificationId); // throws → BullMQ retries with backoff
    }
    case "notify.reminder": {
      const { sendDueReminder } = await import("@/server/services/notify/job-events");
      return (
        (await sendDueReminder((data as NotificationJobs["notify.reminder"]).jobId)) ?? "not-due"
      );
    }
    case "webhook.deliver": {
      const { deliverWebhook } = await import("@/server/services/notify/webhooks-out");
      return deliverWebhook((data as NotificationJobs["webhook.deliver"]).deliveryId);
    }
    case "qbo.sync": {
      const { syncOne } = await import("@/server/services/accounting/qbo-sync");
      const d = data as NotificationJobs["qbo.sync"];
      return (await syncOne(d.entity, d.entityId)).status;
    }
    case "campaign.deliver": {
      const { deliverCampaign } = await import("@/server/services/marketing/campaigns");
      const r = await deliverCampaign((data as NotificationJobs["campaign.deliver"]).campaignId, {
        maxBatches: 40,
      });
      return r.done ? "sent" : "partial"; // the campaigns.dispatch tick resumes partial sends
    }
    default:
      throw new Error(`Unknown notification job: ${String(name)}`);
  }
}
