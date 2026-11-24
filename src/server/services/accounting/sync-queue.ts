/**
 * Marks a record for push to the accounting system and enqueues the push. Best-effort: never throws
 * (an invoice or payment must not fail because QuickBooks or Redis is down). Without a live
 * connection nothing is recorded. The worker's "qbo.retry" sweep picks up anything left PENDING/FAILED.
 */
import "server-only";

import { db } from "@/server/db";
import { enqueue } from "@/server/jobs/queues";

export const SYNC_ENTITIES = ["Client", "Invoice", "Payment", "Refund", "CreditNote"] as const;
export type SyncEntity = (typeof SYNC_ENTITIES)[number];

export async function queueSync(entity: SyncEntity, entityId: string) {
  try {
    const conn = await db.integrationConnection.findUnique({
      where: { provider: "QUICKBOOKS" },
      select: { status: true },
    });
    if (!conn || conn.status !== "CONNECTED") return false;
    await db.syncRecord.upsert({
      where: { provider_entity_entityId: { provider: "QUICKBOOKS", entity, entityId } },
      create: {
        provider: "QUICKBOOKS",
        entity,
        entityId,
        status: "PENDING",
        nextAttemptAt: new Date(),
      },
      update: { status: "PENDING", attempts: 0, lastError: null, nextAttemptAt: new Date() },
    });
    await enqueue(
      "qbo.sync",
      { entity, entityId },
      { jobId: `qbo-${entity}-${entityId}-${Date.now()}` },
    );
    return true;
  } catch (err) {
    console.warn(`[qbo] queue ${entity} ${entityId} failed: ${(err as Error).message}`);
    return false;
  }
}
