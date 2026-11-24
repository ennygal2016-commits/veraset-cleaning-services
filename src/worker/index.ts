/**
 * BullMQ worker process. Run with `pnpm worker` (separate from the Next.js server).
 * Queues: "system" (heartbeat, nightly recurring-plan generation 02:00 Toronto, late check-in
 * watcher every 5 min, invoices.daily 09:00, invoices.sweep every 15 min, qbo.retry every 10 min) and "notifications" (booking reminders, holds, task reminders).
 */
import { Queue, Worker } from "bullmq";

import { handleNotificationJob } from "@/server/jobs/booking-jobs";
import { NOTIFICATIONS_QUEUE, type NotificationJobs } from "@/server/jobs/queues";
import { captureError, initSentry } from "@/server/observability/sentry";
import { createRedis } from "@/server/redis";
import { retryDue } from "@/server/services/accounting/qbo-sync";
import { runDunning } from "@/server/services/billing/dunning";
import { billPendingJobs, finaliseMonthlyDrafts } from "@/server/services/billing/invoices";
import { alertOverdueKeys } from "@/server/services/inventory/keys";
import { sweepNotifications } from "@/server/services/notify/engine";
import { quoteExpiringSweep, remindersSweep } from "@/server/services/notify/job-events";
import { retryWebhooks } from "@/server/services/notify/webhooks-out";
import { flagLateCheckIns } from "@/server/services/jobs/late-watch";
import { generateAllPlans } from "@/server/services/plan-jobs";
import { sendDocumentReminders } from "@/server/services/staff/hr";

const QUEUE = "system";
const HEARTBEAT_EVERY_MS = 30_000;

const log = (msg: string, extra?: Record<string, unknown>) =>
  console.log(`[worker] ${new Date().toISOString()} ${msg}`, extra ?? "");

async function main() {
  await initSentry("worker");
  const queueConnection = createRedis();
  const workerConnection = createRedis();

  const queue = new Queue(QUEUE, { connection: queueConnection });

  const worker = new Worker(
    QUEUE,
    async (job) => {
      if (job.name === "heartbeat") {
        log("heartbeat", { jobId: job.id, attemptsMade: job.attemptsMade });
        return { ok: true, at: new Date().toISOString() };
      }
      if (job.name === "plans.generate") {
        const r = await generateAllPlans();
        log("plans.generate", r);
        return r;
      }
      if (job.name === "staff.documents") {
        const sent = await sendDocumentReminders();
        log("staff.documents", { sent });
        return { sent };
      }
      if (job.name === "invoices.daily") {
        // 09:00 Toronto: overdue flags + due reminders, then the monthly consolidated invoices on their day.
        const dunning = await runDunning();
        const finalised = await finaliseMonthlyDrafts();
        log("invoices.daily", { ...dunning, finalised });
        return { ...dunning, finalised };
      }
      if (job.name === "invoices.sweep") {
        const billed = await billPendingJobs();
        if (billed) log("invoices.sweep", { billed });
        return { billed };
      }
      if (job.name === "qbo.retry") {
        const r = await retryDue();
        if (r.tried) log("qbo.retry", r);
        return r;
      }
      if (job.name === "notify.sweep") {
        // Due scheduled messages (rating requests, quiet-hours SMS), stuck deliveries, webhook retries.
        const [n, w] = await Promise.all([sweepNotifications(), retryWebhooks()]);
        if (n.due || w.tried) log("notify.sweep", { ...n, webhooks: w });
        return { ...n, webhooks: w };
      }
      if (job.name === "notify.reminders") {
        const r = await remindersSweep();
        if (r.sent) log("notify.reminders", r);
        return r;
      }
      if (job.name === "notify.quotes") {
        const r = await quoteExpiringSweep();
        log("notify.quotes", r);
        return r;
      }
      if (job.name === "keys.overdue") {
        const alerted = await alertOverdueKeys();
        if (alerted) log("keys.overdue", { alerted });
        return { alerted };
      }
      if (job.name === "jobs.late-watch") {
        const flagged = await flagLateCheckIns();
        if (flagged) log("jobs.late-watch", { flagged });
        return { flagged };
      }
      if (job.name === "reports.scheduled") {
        const r = await (await import("@/server/services/reports/schedules")).runDueSchedules();
        if (r.due) log("reports.scheduled", r);
        return r;
      }
      if (job.name === "privacy.retention") {
        const { runRetention } = await import("@/server/services/privacy/retention");
        const { counts } = await runRetention();
        log("privacy.retention", counts);
        return counts;
      }
      if (job.name === "reports.refresh") {
        const at = await (await import("@/server/services/reports/clients")).refreshReportViews();
        log("reports.refresh", { at });
        return { at };
      }
      if (job.name === "cms.publish") {
        const r = await (await import("@/server/services/marketing/cms")).publishDue();
        if (r.published) log("cms.publish", r);
        return r;
      }
      if (job.name === "campaigns.dispatch") {
        const r = await (await import("@/server/services/marketing/campaigns")).dispatchCampaigns();
        if (r.launched || r.resumed) log("campaigns.dispatch", r);
        return r;
      }
      if (job.name === "referrals.sweep") {
        const r = await (await import("@/server/services/marketing/referrals")).sweepReferrals();
        if (r.rewarded) log("referrals.sweep", r);
        return r;
      }
      if (job.name === "reviews.google") {
        const r = await (
          await import("@/server/services/marketing/reviews")
        ).importGoogleReviews(null);
        log("reviews.google", r);
        return r;
      }
      throw new Error(`Unknown job: ${job.name}`);
    },
    { connection: workerConnection, concurrency: 5 },
  );

  const notifications = new Worker(
    NOTIFICATIONS_QUEUE,
    async (job) => {
      const result = await handleNotificationJob(
        job.name as keyof NotificationJobs,
        job.data,
        new Date(job.timestamp),
      );
      log(`${job.name} → ${String(result)}`, { jobId: job.id });
      return result;
    },
    { connection: createRedis(), concurrency: 5 },
  );
  notifications.on("failed", (job, err) => {
    log(`notification failed: ${job?.name}`, { error: err.message });
    captureError(err, { queue: "notifications", job: job?.name, jobId: job?.id });
  });
  notifications.on("error", (err) => log("notifications worker error", { error: err.message }));

  worker.on("ready", () => log(`connected, listening on "${QUEUE}" and "${NOTIFICATIONS_QUEUE}"`));
  worker.on("failed", (job, err) => {
    log(`job failed: ${job?.name}`, { error: err.message });
    captureError(err, { queue: "default", job: job?.name, jobId: job?.id });
  });
  worker.on("error", (err) => log("worker error", { error: err.message }));

  await queue.upsertJobScheduler(
    "heartbeat",
    { every: HEARTBEAT_EVERY_MS },
    { name: "heartbeat", opts: { removeOnComplete: 100, removeOnFail: 100 } },
  );
  await queue.add("heartbeat", {}, { removeOnComplete: 100 }); // immediate first beat
  // Keep recurring plans generated 8 weeks ahead (nightly) and watch for late check-ins.
  await queue.upsertJobScheduler(
    "plans.generate",
    { pattern: "0 2 * * *", tz: "America/Toronto" },
    { name: "plans.generate", opts: { removeOnComplete: 30, removeOnFail: 30 } },
  );
  await queue.upsertJobScheduler(
    "staff.documents",
    { pattern: "0 8 * * *", tz: "America/Toronto" },
    { name: "staff.documents", opts: { removeOnComplete: 30, removeOnFail: 30 } },
  );
  // Billing: daily dunning + monthly invoices, a sweep for unbilled finished jobs, QuickBooks retries.
  await queue.upsertJobScheduler(
    "invoices.daily",
    { pattern: "0 9 * * *", tz: "America/Toronto" },
    { name: "invoices.daily", opts: { removeOnComplete: 30, removeOnFail: 30 } },
  );
  await queue.upsertJobScheduler(
    "invoices.sweep",
    { every: 15 * 60_000 },
    { name: "invoices.sweep", opts: { removeOnComplete: 50, removeOnFail: 50 } },
  );
  await queue.upsertJobScheduler(
    "qbo.retry",
    { every: 10 * 60_000 },
    { name: "qbo.retry", opts: { removeOnComplete: 50, removeOnFail: 50 } },
  );
  // Notification engine: due/stuck deliveries every minute, visit reminders every 15 min, expiring quotes daily.
  await queue.upsertJobScheduler(
    "notify.sweep",
    { every: 60_000 },
    { name: "notify.sweep", opts: { removeOnComplete: 50, removeOnFail: 50 } },
  );
  await queue.upsertJobScheduler(
    "notify.reminders",
    { every: 15 * 60_000 },
    { name: "notify.reminders", opts: { removeOnComplete: 50, removeOnFail: 50 } },
  );
  await queue.upsertJobScheduler(
    "notify.quotes",
    { pattern: "0 10 * * *", tz: "America/Toronto" },
    { name: "notify.quotes", opts: { removeOnComplete: 30, removeOnFail: 30 } },
  );
  await queue.upsertJobScheduler(
    "keys.overdue",
    { pattern: "15 * * * *", tz: "America/Toronto" },
    { name: "keys.overdue", opts: { removeOnComplete: 30, removeOnFail: 30 } },
  );
  await queue.upsertJobScheduler(
    "reports.scheduled",
    { every: 15 * 60_000 },
    { name: "reports.scheduled", opts: { removeOnComplete: 50, removeOnFail: 50 } },
  );
  await queue.upsertJobScheduler(
    "privacy.retention",
    { pattern: "30 3 * * *", tz: "America/Toronto" },
    { name: "privacy.retention", opts: { removeOnComplete: 30, removeOnFail: 30 } },
  );
  await queue.upsertJobScheduler(
    "reports.refresh",
    { pattern: "0 3 * * *", tz: "America/Toronto" },
    { name: "reports.refresh", opts: { removeOnComplete: 30, removeOnFail: 30 } },
  );
  await queue.upsertJobScheduler(
    "cms.publish",
    { every: 5 * 60_000 },
    { name: "cms.publish", opts: { removeOnComplete: 50, removeOnFail: 50 } },
  );
  await queue.upsertJobScheduler(
    "campaigns.dispatch",
    { every: 60_000 },
    { name: "campaigns.dispatch", opts: { removeOnComplete: 50, removeOnFail: 50 } },
  );
  await queue.upsertJobScheduler(
    "referrals.sweep",
    { pattern: "20 * * * *", tz: "America/Toronto" },
    { name: "referrals.sweep", opts: { removeOnComplete: 30, removeOnFail: 30 } },
  );
  await queue.upsertJobScheduler(
    "reviews.google",
    { pattern: "30 6 * * *", tz: "America/Toronto" },
    { name: "reviews.google", opts: { removeOnComplete: 30, removeOnFail: 30 } },
  );
  await queue.upsertJobScheduler(
    "jobs.late-watch",
    { every: 5 * 60_000 },
    { name: "jobs.late-watch", opts: { removeOnComplete: 50, removeOnFail: 50 } },
  );

  const shutdown = async (signal: string) => {
    log(`${signal} received, shutting down`);
    await worker.close();
    await notifications.close();
    await queue.close();
    queueConnection.disconnect();
    workerConnection.disconnect();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("[worker] fatal", err);
  captureError(err, { job: "fatal" });
  process.exit(1);
});
