/**
 * Audit log helper. Every create/update/delete, every sensitive reveal and every security event
 * (login, logout, failed login, 2FA changes, permission denials) goes through logAudit().
 *
 * Secrets never reach the log: *Enc columns, password hashes, tokens and 2FA material are
 * replaced with "[redacted]" in before/after snapshots.
 */
import type { AuditAction, Prisma } from "@prisma/client";

import { db } from "@/server/db/client";

export type AuditActor = { id: string } | "system" | "worker" | "webhook" | null;

export type AuditInput = {
  actor: AuditActor;
  action: AuditAction;
  /** Entity type, e.g. "User", "Session", "Client". */
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string;
  ip?: string | null;
  userAgent?: string | null;
};

const SECRET_KEY = /(Enc|Hash|password|token|secret|backupCodes?|sessionToken)$/i;

/** Deep-copy with secret-looking keys redacted. Exported for tests. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || depth > 6) return value ?? null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        SECRET_KEY.test(k) && v != null ? "[redacted]" : redact(v, depth + 1),
      ]),
    );
  }
  if (typeof value === "bigint") return value.toString();
  return value;
}

function actorFields(actor: AuditActor): {
  actorId: string | null;
  actorType: "USER" | "SYSTEM" | "WORKER" | "WEBHOOK";
} {
  if (actor === null) return { actorId: null, actorType: "USER" }; // anonymous visitor
  if (actor === "system") return { actorId: null, actorType: "SYSTEM" };
  if (actor === "worker") return { actorId: null, actorType: "WORKER" };
  if (actor === "webhook") return { actorId: null, actorType: "WEBHOOK" };
  return { actorId: actor.id, actorType: "USER" };
}

/**
 * Write an audit entry. Never throws: a failed audit write is reported but must not break the
 * user's action (e.g. lock someone out of signing in).
 */
export async function logAudit(
  input: AuditInput,
  client: Pick<typeof db, "auditLog"> = db,
): Promise<void> {
  try {
    await client.auditLog.create({
      data: {
        ...actorFields(input.actor),
        action: input.action,
        entityType: input.entity,
        entityId: input.entityId ?? null,
        before:
          input.before === undefined ? undefined : (redact(input.before) as Prisma.InputJsonValue),
        after:
          input.after === undefined ? undefined : (redact(input.after) as Prisma.InputJsonValue),
        reason: input.reason?.slice(0, 500),
        ipAddress: input.ip ?? null,
        userAgent: input.userAgent?.slice(0, 500) ?? null,
      },
    });
  } catch (err) {
    console.error("[audit] failed to write audit log", {
      action: input.action,
      entity: input.entity,
      error: (err as Error).message,
    });
  }
}

/** File/PDF access to personal information (staff documents, client files, pay statements): EXPORT row with IP. */
export async function auditDownload(
  actor: { id: string },
  entity: string,
  entityId: string,
  reason: string,
): Promise<void> {
  const { requestContext } = await import("@/server/auth/request-context");
  const { ip, userAgent } = await requestContext().catch(() => ({ ip: null, userAgent: null }));
  await logAudit({ actor, action: "EXPORT", entity, entityId, reason, ip, userAgent });
}
