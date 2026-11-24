"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { duplicatesAction, mergeAction } from "@/server/actions/clients";

type Candidate = Awaited<ReturnType<typeof duplicatesAction>>[number];

/** Pick a duplicate, choose which record survives, confirm. Everything moves to the survivor. */
export function MergeDialog({
  open,
  onOpenChange,
  client,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  client: { id: string; name: string };
}) {
  const router = useRouter();
  const [candidates, setCandidates] = React.useState<Candidate[] | null>(null);
  const [other, setOther] = React.useState<string>("");
  const [survivor, setSurvivor] = React.useState<"this" | "other">("this");
  const [pending, start] = React.useTransition();
  React.useEffect(() => {
    if (open) void duplicatesAction(client.id).then(setCandidates);
    else {
      setCandidates(null);
      setOther("");
      setSurvivor("this");
    }
  }, [open, client.id]);
  const picked = candidates?.find((c) => c.id === other);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!picked) return;
            const [keep, drop] =
              survivor === "this" ? [client.id, picked.id] : [picked.id, client.id];
            start(async () => {
              const r = await mergeAction(keep, drop);
              if (!r.ok) return void toast.error(r.error);
              const moved = Object.values(r.moved).reduce((s, n) => s + n, 0);
              toast.success(`Merged: ${moved} record${moved === 1 ? "" : "s"} moved`);
              onOpenChange(false);
              router.push(`/admin/clients/${keep}`);
              router.refresh();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>Merge a duplicate of {client.name}</DialogTitle>
            <DialogDescription>
              Jobs, invoices, properties, contacts, tickets, notes and everything else move to the
              record you keep. The other is removed. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-ink">Possible duplicates</legend>
            {candidates === null && (
              <p className="text-sm text-ink-muted" role="status">
                Looking for duplicates…
              </p>
            )}
            {candidates?.length === 0 && (
              <p className="text-sm text-ink-2">
                No likely duplicates (same email, phone or a very similar name).
              </p>
            )}
            {candidates?.map((c) => (
              <label
                key={c.id}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-input border border-line px-3 py-2 has-[:checked]:border-green has-[:checked]:bg-green-tint"
              >
                <input
                  type="radio"
                  name="dup"
                  value={c.id}
                  checked={other === c.id}
                  onChange={() => setOther(c.id)}
                  className="size-4 accent-green"
                />
                <span className="flex flex-col text-[15px]">
                  <span className="font-semibold text-ink">
                    {c.displayName} <span className="font-normal text-ink-muted">#{c.number}</span>
                  </span>
                  <span className="text-xs text-ink-muted">
                    {c.why} ·{" "}
                    {[c.email, c.phone].filter(Boolean).join(" · ") || "no contact details"}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          {picked && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-semibold text-ink">Keep which record?</legend>
              {(["this", "other"] as const).map((k) => (
                <label key={k} className="flex min-h-11 items-center gap-2 text-[15px]">
                  <input
                    type="radio"
                    name="survivor"
                    checked={survivor === k}
                    onChange={() => setSurvivor(k)}
                    className="size-4 accent-green"
                  />
                  {k === "this"
                    ? `${client.name} (this client)`
                    : `${picked.displayName} #${picked.number}`}
                </label>
              ))}
              <p className="text-xs text-ink-muted">
                The kept record&apos;s details win; empty fields are filled from the other. Tags are
                combined and credit balances added.
              </p>
            </fieldset>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={!picked || pending}>
              {pending ? "Merging…" : "Merge clients"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
