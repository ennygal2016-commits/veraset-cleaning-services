"use client";

import * as React from "react";
import { AlertTriangle, OctagonAlert } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Conflict } from "@/server/services/scheduling";

export type PendingConflict = {
  title: string;
  conflicts: Conflict[];
  retry: (reason: string) => Promise<void>;
};

/** Conflict card: lists errors (red) and warnings (amber); "Assign anyway" needs a reason (audited). */
export function ConflictDialog({
  pending,
  onClose,
}: {
  pending: PendingConflict | null;
  onClose: () => void;
}) {
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => setReason(""), [pending]);
  const errors = pending?.conflicts.filter((c) => c.severity === "error") ?? [];
  return (
    <Dialog open={Boolean(pending)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!pending || reason.trim().length < 3) return;
            setBusy(true);
            await pending.retry(reason.trim());
            setBusy(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {errors.length ? "Conflict" : "Check before assigning"}: {pending?.title}
            </DialogTitle>
            <DialogDescription>
              {errors.length ? "This breaks a scheduling rule." : "This works but has warnings."}{" "}
              You can override with a reason; it&apos;s recorded in the audit log.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-2" aria-label="Conflicts" data-conflicts>
            {pending?.conflicts.map((c, i) => (
              <li
                key={i}
                className={cn(
                  "flex items-start gap-2 rounded-xl border p-3 text-[15px]",
                  c.severity === "error"
                    ? "border-coral bg-coral-tint text-coral"
                    : "border-sun bg-sun-tint text-sun-ink",
                )}
                data-conflict={c.type}
              >
                {c.severity === "error" ? (
                  <OctagonAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
                )}
                <span>
                  <span className="sr-only">
                    {c.severity === "error" ? "Error: " : "Warning: "}
                  </span>
                  {c.message}
                </span>
              </li>
            ))}
          </ul>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Reason to override
            <input
              className="min-h-11 rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Client agreed to a later start"
            />
          </label>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={errors.length ? "destructive" : "primary"}
              disabled={busy || reason.trim().length < 3}
            >
              {busy ? "Saving…" : "Assign anyway"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
