import { EVENT_BY_KEY } from "@/lib/notify-events";
import { cn } from "@/lib/utils";
import type { LogRow } from "@/server/services/notify/admin";

const at = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
export const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  QUEUED: { label: "Queued", cls: "bg-blue-tint text-blue" },
  SENT: { label: "Sent", cls: "bg-neutral-tint text-ink-2" },
  DELIVERED: { label: "Delivered", cls: "bg-green-tint text-green-dark" },
  READ: { label: "Read", cls: "bg-green-tint text-green-dark" },
  BOUNCED: { label: "Bounced", cls: "bg-coral-tint text-coral" },
  FAILED: { label: "Failed", cls: "bg-coral-tint text-coral" },
  SUPPRESSED: { label: "Not sent", cls: "bg-sun-tint text-sun-ink" },
};
const CH: Record<string, string> = { EMAIL: "Email", SMS: "SMS", IN_APP: "Push", PUSH: "Push" };

/** Message log rows (settings log, client and staff timelines). */
export function DeliveryLog({ rows, compact = false }: { rows: LogRow[]; compact?: boolean }) {
  if (!rows.length) return <p className="text-ink-2">No messages yet.</p>;
  return (
    <ol className="flex flex-col divide-y divide-line" data-testid="delivery-log">
      {rows.map((n) => {
        const s = STATUS_STYLE[n.status] ?? { label: n.status, cls: "bg-neutral-tint text-ink-2" };
        const label = n.event?.startsWith("test:")
          ? `Test: ${EVENT_BY_KEY.get(n.event.slice(5))?.label ?? n.event}`
          : (EVENT_BY_KEY.get(n.event ?? "")?.label ?? n.event ?? "Message");
        return (
          <li
            key={n.id}
            className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-[15px]"
            data-log-event={n.event}
            data-log-status={n.status}
          >
            <span className="min-w-0 flex-1">
              <span className="font-semibold text-ink">{label}</span>{" "}
              <span className="text-sm text-ink-2">
                · {CH[n.channel] ?? n.channel}
                {n.toAddress ? ` · ${n.toAddress}` : ""}
              </span>
              {!compact && (
                <span className="block truncate text-sm text-ink-2">{n.subject ?? n.body}</span>
              )}
              {n.error && <span className="block text-sm text-coral">{n.error}</span>}
            </span>
            <span className="flex flex-col items-end gap-1 text-right">
              <span className={cn("rounded-pill px-2.5 py-0.5 text-xs font-semibold", s.cls)}>
                {s.label}
              </span>
              <span className="text-xs text-ink-muted">
                {n.status === "QUEUED" && n.scheduledFor
                  ? `Scheduled ${at(n.scheduledFor)}`
                  : at(n.deliveredAt ?? n.sentAt ?? n.createdAt)}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
