"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Send, Sparkles, Undo2 } from "lucide-react";
import { toast } from "sonner";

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
import type { PreviewRow } from "@/server/services/dispatch-shifts";
import {
  autoAssignApplyAction,
  autoAssignPreviewAction,
  discardAction,
  publishAction,
} from "@/server/actions/schedule";

/** "Publish changes (n)" + discard: drafts are yellow until published; publishing notifies staff and clients. */
export function PublishBar({ drafts }: { drafts: number }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {drafts > 0 && (
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() =>
            window.confirm(`Discard ${drafts} unpublished change${drafts === 1 ? "" : "s"}?`) &&
            start(async () => {
              const r = await discardAction();
              if (!r.ok) return void toast.error(r.error);
              toast.success("Drafts discarded");
              router.refresh();
            })
          }
        >
          <Undo2 aria-hidden /> Discard
        </Button>
      )}
      <Button
        size="sm"
        variant={drafts ? "sun" : "secondary"}
        disabled={pending || !drafts}
        onClick={() =>
          start(async () => {
            const r = await publishAction();
            if (!r.ok) return void toast.error(r.error);
            toast.success(
              `Published ${r.jobs} job${r.jobs === 1 ? "" : "s"} · ${r.staffNotified} cleaner${r.staffNotified === 1 ? "" : "s"} and ${r.clientsNotified} client${r.clientsNotified === 1 ? "" : "s"} notified`,
            );
            router.refresh();
          })
        }
        data-drafts={drafts}
      >
        <Send aria-hidden /> {pending ? "Publishing…" : `Publish changes (${drafts})`}
      </Button>
    </div>
  );
}

/** Auto-assign preview for the day: tick the proposals to keep, then save them as drafts. */
export function AutoAssign({ ymd }: { ymd: string }) {
  const router = useRouter();
  const [rows, setRows] = React.useState<PreviewRow[] | null>(null);
  const [keep, setKeep] = React.useState<Set<string>>(new Set());
  const [pending, start] = React.useTransition();
  const open = () =>
    start(async () => {
      const r = await autoAssignPreviewAction(ymd);
      if (!r.ok) return void toast.error(r.error);
      setRows(r.rows);
      setKeep(new Set(r.rows.filter((x) => x.staffIds.length).map((x) => x.jobId)));
    });
  const fillable = rows?.filter((r) => r.staffIds.length) ?? [];
  return (
    <>
      <Button size="sm" variant="secondary" onClick={open} disabled={pending}>
        <Sparkles aria-hidden /> {pending && !rows ? "Thinking…" : "Auto-assign"}
      </Button>
      <Dialog open={rows !== null} onOpenChange={(o) => !o && setRows(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Auto-assign preview</DialogTitle>
            <DialogDescription>
              Ranked by zone, availability, client preference, skills, workload and travel. Nothing
              changes until you save; saved picks become drafts to publish.
            </DialogDescription>
          </DialogHeader>
          {rows?.length === 0 && (
            <p className="text-ink-2">Every job on this day is fully staffed.</p>
          )}
          <ul className="flex flex-col gap-2">
            {rows?.map((r) => (
              <li
                key={r.jobId}
                className={cn(
                  "flex items-start gap-3 rounded-xl border p-3",
                  r.unfilled ? "border-coral/40" : "border-line",
                )}
              >
                <input
                  type="checkbox"
                  className="mt-1 size-5 accent-green"
                  aria-label={`Use proposal for J-${r.number}`}
                  disabled={!r.staffIds.length}
                  checked={keep.has(r.jobId)}
                  onChange={(e) =>
                    setKeep((s) => {
                      const n = new Set(s);
                      if (e.target.checked) n.add(r.jobId);
                      else n.delete(r.jobId);
                      return n;
                    })
                  }
                />
                <div className="min-w-0 flex-1 text-[15px]">
                  <p className="font-semibold text-ink">
                    J-{r.number} · {r.client}{" "}
                    <span className="font-normal text-ink-muted">{r.when}</span>
                  </p>
                  <p className="text-ink-2">
                    {r.names.length ? r.names.join(" + ") : "No eligible cleaner"}
                    {r.unfilled ? (
                      <span className="text-coral"> · {r.unfilled} still needed</span>
                    ) : null}
                  </p>
                  {r.candidates[0] && (
                    <p className="text-xs text-ink-muted">
                      {r.candidates[0].reasons.join(" · ")}
                      {r.candidates[0].conflicts.length
                        ? ` · ${r.candidates[0].conflicts.length} warning(s)`
                        : ""}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRows(null)}>
              Cancel
            </Button>
            <Button
              disabled={pending || !keep.size}
              onClick={() =>
                start(async () => {
                  const r = await autoAssignApplyAction(
                    fillable
                      .filter((x) => keep.has(x.jobId))
                      .map((x) => ({ jobId: x.jobId, staffIds: x.staffIds })),
                  );
                  if (!r.ok) return void toast.error(r.error);
                  toast.success(
                    `${r.assigned} assignment${r.assigned === 1 ? "" : "s"} saved as drafts${r.skipped.length ? ` · ${r.skipped.length} skipped (changed since preview)` : ""}`,
                  );
                  setRows(null);
                  router.refresh();
                })
              }
            >
              Save {keep.size} as drafts
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
