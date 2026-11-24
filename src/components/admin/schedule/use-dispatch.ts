"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import type { Conflict } from "@/server/services/scheduling";

import type { PendingConflict } from "./conflict-dialog";

type Result = { ok: boolean; error?: string; conflicts?: Conflict[] };

/**
 * Runs a dispatch action. Conflicts open the conflict card; "Assign anyway" re-runs the same action
 * with the reason. Success refreshes the board (server components re-render with the new drafts).
 */
export function useDispatch() {
  const router = useRouter();
  const [pending, setPending] = React.useState<PendingConflict | null>(null);
  const [busy, start] = React.useTransition();
  const run = React.useCallback(
    (title: string, action: (reason: string | null) => Promise<Result>, success?: string) =>
      start(async () => {
        const r = await action(null);
        if (r.ok) {
          if (r.conflicts?.length)
            toast.warning(
              `${title}: saved with ${r.conflicts.length} warning${r.conflicts.length === 1 ? "" : "s"}`,
            );
          else if (success) toast.success(success);
          router.refresh();
          return;
        }
        if (r.conflicts?.length) {
          setPending({
            title,
            conflicts: r.conflicts,
            retry: async (reason) => {
              const again = await action(reason);
              if (!again.ok) return void toast.error(again.error ?? "Couldn't save.");
              setPending(null);
              toast.success(`${success ?? "Saved"} (override recorded)`);
              router.refresh();
            },
          });
          return;
        }
        toast.error(r.error ?? "Couldn't save.");
      }),
    [router],
  );
  return { run, busy, pending, clearPending: () => setPending(null) };
}
