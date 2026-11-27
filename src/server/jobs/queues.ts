/**
 * Producer side of the "notifications" BullMQ queue (consumer: src/worker/index.ts).
 * Enqueueing is best-effort with a short timeout: a booking must never fail because Redis is down.
 */
import "server-only";

import { Queue, type JobsOptions } from "bullmq";

import { createRedis, redisConfigured } from "@/server/redis";

export const NOTIFICATIONS_QUEUE = "notifications";

export type AbandonedReminder = {
  key: string;
  email: string;
  firstName?: string;
  serviceName: string;
  resumeUrl: string;
  stage: "1h" | "24h";
};

export type NotificationJobs = {
  "booking.abandoned": AbandonedReminder;
  /** Cancel a REQUESTED job whose card was never confirmed, freeing the slot. */
  "booking.release-hold": { jobId: string };
  /** CRM follow-up reminder; skipped if the task was done, deleted or re-timed. */
  "task.reminder": { taskId: string; remindAt: string };
  /** Dunning reminder N for an overdue invoice; the handler re-checks (stops when paid). */
  "invoice.dunning": { invoiceId: string; step: number };
  /** Bill a completed / cancelled-with-fee / no-access job (idempotent). */
  "invoice.for-job": { jobId: string };
  /** Notification engine: deliver one Notification row (retries with backoff). */
  "notify.deliver": { notificationId: string };
  /** Visit reminder check (48 h / 24 h); re-checks the job when it fires. */
  "notify.reminder": { jobId: string; kind: "48h" | "24h"; windowStart: string };
  /** Outgoing webhook delivery (signed POST, retries). */
  "webhook.deliver": { deliveryId: string };
  /** Email campaign: send queued recipients in batches. */
  "campaign.deliver": { campaignId: string };
  /** Push one record to QuickBooks Online. */
  "qbo.sync": {
    entity: "Client" | "Invoice" | "Payment" | "Refund" | "CreditNote";
    entityId: string;
  };
};

const g = globalThis as unknown as { notificationsQueue?: Queue };

function queue(): Queue {
  if (!g.notificationsQueue) {
    g.notificationsQueue = new Queue(NOTIFICATIONS_QUEUE, {
      connection: createRedis({ connectTimeout: 2_000, enableOfflineQueue: false }),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 30_000 },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });
    g.notificationsQueue.on("error", () => {}); // surfaced via the timeouts below
  }
  return g.notificationsQueue;
}

async function withTimeout<T>(p: Promise<T>, label: string, ms = 2_500): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms))),
    ]).then((v) => {
      if (v === null) console.warn(`[queue] ${label} timed out (is Redis running?)`);
      return v;
    });
  } catch (err) {
    console.warn(`[queue] ${label} failed: ${(err as Error).message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function enqueue<N extends keyof NotificationJobs>(
  name: N,
  data: NotificationJobs[N],
  opts: JobsOptions = {},
) {
  if (!redisConfigured) return null; // no Redis on this host: nothing consumes the queue
  return withTimeout(queue().add(name, data, opts), `add ${name}`);
}

/** BullMQ custom job ids may not contain ":". */
const abandonedId = (key: string, stage: AbandonedReminder["stage"]) => `abandoned-${key}-${stage}`;

export const ABANDONED_DELAYS_MS = { "1h": 60 * 60_000, "24h": 24 * 60 * 60_000 } as const;

/** Idempotent per booking key + stage: re-capturing the email doesn't duplicate reminders. */
export async function scheduleAbandonedReminders(data: Omit<AbandonedReminder, "stage">) {
  await Promise.all(
    (["1h", "24h"] as const).map((stage) =>
      enqueue(
        "booking.abandoned",
        { ...data, stage },
        { jobId: abandonedId(data.key, stage), delay: ABANDONED_DELAYS_MS[stage] },
      ),
    ),
  );
}

export async function cancelAbandonedReminders(key: string) {
  if (!redisConfigured) return;
  await Promise.all(
    (["1h", "24h"] as const).map((stage) =>
      withTimeout(queue().remove(abandonedId(key, stage)), `remove ${stage}`),
    ),
  );
}

export const HOLD_MINUTES = 30;

export async function scheduleHoldRelease(jobId: string) {
  await enqueue(
    "booking.release-hold",
    { jobId },
    { jobId: `hold-${jobId}`, delay: HOLD_MINUTES * 60_000 },
  );
}
