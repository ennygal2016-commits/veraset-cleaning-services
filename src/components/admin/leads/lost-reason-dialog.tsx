"use client";

import * as React from "react";

import { LOST_REASONS } from "@/lib/pipeline";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";

/** Moving a lead to Lost requires a reason (pick one, "Other" needs a note). */
export function LostReasonDialog({
  lead,
  onCancel,
  onConfirm,
}: {
  lead: { name: string } | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = React.useState<string>("");
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (lead) {
      setReason("");
      setNote("");
      setError(null);
    }
  }, [lead]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason) return setError("Choose a reason");
    if (reason === "Other" && note.trim().length < 3)
      return setError("Describe why the lead was lost");
    onConfirm(note.trim() ? `${reason}: ${note.trim()}` : reason);
  };
  return (
    <Dialog open={Boolean(lead)} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
          <DialogHeader>
            <DialogTitle>Mark {lead?.name ?? "lead"} as lost</DialogTitle>
            <DialogDescription>The reason feeds the lost-reasons report.</DialogDescription>
          </DialogHeader>
          <fieldset
            className="flex flex-col gap-2"
            aria-describedby={error ? "lost-error" : undefined}
          >
            <legend className="mb-1 text-sm font-semibold text-ink">Reason</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {LOST_REASONS.map((r) => (
                <label
                  key={r}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-input border border-line px-3 has-[:checked]:border-green has-[:checked]:bg-green-tint"
                >
                  <input
                    type="radio"
                    name="lost-reason"
                    value={r}
                    checked={reason === r}
                    onChange={() => setReason(r)}
                    className="size-4 accent-green"
                  />
                  <span className="text-[15px]">{r}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <FormField
            id="lost-note"
            label={reason === "Other" ? "What happened?" : "Note (optional)"}
          >
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={250}
            />
          </FormField>
          {error && (
            <p id="lost-error" role="alert" className="text-sm font-medium text-coral">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive">
              Mark as lost
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
