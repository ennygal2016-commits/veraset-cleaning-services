"use client";

import { AlertTriangle, CloudOff, Loader2, RefreshCw, Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { useStaffApp } from "./provider";

const KIND: Record<string, string> = {
  tick: "Checklist tick",
  photo: "Photo",
  checkin: "Check-in",
  checkout: "Check-out",
  onmyway: "On my way",
  issue: "Issue report",
};

/** Header chip: Offline · n waiting / Syncing / Synced / n need attention — opens the queue. */
export function SyncIndicator() {
  const { ops, status, syncNow, dismiss, retry } = useStaffApp();
  const pending = ops.filter((o) => o.state === "pending");
  const failed = ops.filter((o) => o.state === "failed");
  const label = failed.length
    ? `${failed.length} need${failed.length === 1 ? "s" : ""} attention`
    : !status.online
      ? pending.length
        ? `Offline · ${pending.length} waiting`
        : "Offline"
      : status.syncing || pending.length
        ? `Syncing${pending.length ? ` ${pending.length}` : ""}`
        : "Synced";
  const tone = failed.length
    ? "bg-coral-tint text-coral"
    : !status.online
      ? "bg-sun-tint text-sun-ink"
      : "bg-green-tint text-green-dark";
  const Icon = failed.length
    ? AlertTriangle
    : !status.online
      ? CloudOff
      : status.syncing || pending.length
        ? Loader2
        : Check;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="sync-indicator"
          data-pending={pending.length}
          data-online={status.online}
          className={cn(
            "inline-flex min-h-11 items-center gap-1.5 rounded-pill px-3 text-[13px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
            tone,
          )}
        >
          <Icon
            aria-hidden
            className={cn("size-4", Icon === Loader2 && "animate-spin motion-reduce:animate-none")}
          />
          <span aria-live="polite">{label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-32px)]">
        <p className="font-semibold text-ink">{status.online ? "Connected" : "You're offline"}</p>
        <p className="mt-1 text-sm text-ink-2">
          {status.online
            ? "Changes are sent as you make them."
            : "Keep working — ticks, photos and check-ins are saved on this phone and sent when you're back online."}
        </p>
        {status.signedOut && (
          <p className="mt-2 text-sm font-semibold text-coral">
            Your session ended. Sign in again to send waiting changes.
          </p>
        )}
        {status.lastSyncAt && (
          <p className="mt-2 text-xs text-ink-muted">
            Last synced{" "}
            {new Date(status.lastSyncAt).toLocaleTimeString("en-CA", {
              hour: "numeric",
              minute: "2-digit",
            })}
          </p>
        )}
        {pending.length > 0 && (
          <p className="mt-3 text-sm text-ink">
            {pending.length} change{pending.length === 1 ? "" : "s"} waiting to send.
          </p>
        )}
        {failed.length > 0 && (
          <ul className="mt-3 flex flex-col gap-2" aria-label="Changes that need attention">
            {failed.map((o) => (
              <li
                key={o.id}
                className="rounded-xl border border-coral/30 bg-coral-tint p-3 text-sm"
              >
                <p className="font-semibold text-ink">{KIND[o.kind] ?? o.kind}</p>
                <p className="text-ink-2">{o.error ?? "The office couldn't apply this change."}</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => void retry(o)}>
                    Try again
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void dismiss(o)}>
                    Discard
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Button
          size="sm"
          variant="secondary"
          className="mt-3 w-full"
          onClick={syncNow}
          disabled={!status.online}
        >
          <RefreshCw aria-hidden className="size-4" /> Sync now
        </Button>
      </PopoverContent>
    </Popover>
  );
}
