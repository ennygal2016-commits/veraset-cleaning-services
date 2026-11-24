/** Audit-log viewer filters (pure): parsed from the URL, shared by the page and the CSV export. */
export const AUDIT_ACTIONS = [
  "CREATE",
  "UPDATE",
  "DELETE",
  "RESTORE",
  "REVEAL",
  "EXPORT",
  "LOGIN",
  "LOGIN_FAILED",
  "LOGOUT",
  "SESSION_TIMEOUT",
  "PERMISSION_DENIED",
  "MFA_ENROLLED",
  "MFA_VERIFIED",
  "MFA_FAILED",
  "MFA_BACKUP_CODES_REGENERATED",
  "PASSWORD_RESET_REQUESTED",
  "PASSWORD_CHANGED",
] as const;
export type AuditActionKey = (typeof AUDIT_ACTIONS)[number];

export type AuditFilters = {
  actorId?: string;
  /** "system" | "worker" | "webhook" for non-user actors */
  actorType?: "SYSTEM" | "WORKER" | "WEBHOOK";
  entity?: string;
  entityId?: string;
  action?: AuditActionKey;
  from?: string;
  to?: string;
  page: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export function parseAuditFilters(sp: Record<string, string | string[] | undefined>): AuditFilters {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const actor = one("actor");
  const action = one("action");
  const entity = one("entity");
  const from = one("from");
  const to = one("to");
  const page = Number(one("page") ?? 1);
  return {
    actorId: actor && UUID.test(actor) ? actor : undefined,
    actorType:
      actor === "system"
        ? "SYSTEM"
        : actor === "worker"
          ? "WORKER"
          : actor === "webhook"
            ? "WEBHOOK"
            : undefined,
    entity: entity && /^[A-Za-z][A-Za-z0-9_.]{0,60}$/.test(entity) ? entity : undefined,
    entityId: one("entityId")?.slice(0, 100),
    action: (AUDIT_ACTIONS as readonly string[]).includes(action ?? "")
      ? (action as AuditActionKey)
      : undefined,
    from: from && YMD.test(from) ? from : undefined,
    to: to && YMD.test(to) ? to : undefined,
    page: Number.isInteger(page) && page > 0 && page < 10_000 ? page : 1,
  };
}

/** Back to a query string (export link, pagination) — empty values dropped. */
export function auditQuery(
  f: Partial<AuditFilters>,
  extra: Record<string, string | number> = {},
): string {
  const q = new URLSearchParams();
  const actor = f.actorId ?? f.actorType?.toLowerCase();
  if (actor) q.set("actor", actor);
  for (const k of ["entity", "entityId", "action", "from", "to"] as const)
    if (f[k]) q.set(k, String(f[k]));
  for (const [k, v] of Object.entries(extra)) q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

export const ACTION_LABEL = (a: string) =>
  a.charAt(0) + a.slice(1).toLowerCase().replace(/_/g, " ");
