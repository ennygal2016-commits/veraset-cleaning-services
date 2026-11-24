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
import { anonymiseAction } from "@/server/actions/clients";

import { nativeSelectClass as sel } from "../leads/native-select";

/** PIPEDA deletion: type the client's name to confirm. Invoices and payments are kept for tax records. */
export function AnonymiseDialog({
  open,
  onOpenChange,
  client,
  privacyRequests,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  client: { id: string; name: string };
  privacyRequests: { id: string; number: number; type: string }[];
}) {
  const router = useRouter();
  const [confirmName, setConfirm] = React.useState("");
  const [requestId, setRequestId] = React.useState(
    privacyRequests.find((p) => p.type === "DELETION")?.id ?? "",
  );
  const [reason, setReason] = React.useState(
    privacyRequests.find((p) => p.type === "DELETION")
      ? `Deletion request #${privacyRequests.find((p) => p.type === "DELETION")!.number}`
      : "",
  );
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await anonymiseAction(client.id, {
                confirmName,
                privacyRequestId: requestId || undefined,
                reason,
              });
              if (!r.ok) return setError(r.error);
              toast.success("Client anonymised");
              onOpenChange(false);
              router.refresh();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>Anonymise {client.name}</DialogTitle>
            <DialogDescription>
              Removes names, contact details, addresses, access codes, notes, files, messages and
              portal logins. Invoices and payments stay (with the bill-to name and address) for tax
              records. This can&apos;t be undone — export the data first if the client asked for a
              copy.
            </DialogDescription>
          </DialogHeader>
          {privacyRequests.length > 0 && (
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
              Privacy request
              <select
                className={sel}
                value={requestId}
                onChange={(e) => setRequestId(e.target.value)}
              >
                <option value="">None</option>
                {privacyRequests.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.number} · {p.type.toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Reason
            <input
              className={sel}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Deletion request by email, 14 Nov"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Type <span className="font-bold text-ink">{client.name}</span> to confirm
            <input
              className={sel}
              value={confirmName}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="off"
            />
          </label>
          {error && (
            <p role="alert" className="text-sm font-medium text-coral">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={pending || confirmName.trim().toLowerCase() !== client.name.toLowerCase()}
            >
              {pending ? "Anonymising…" : "Anonymise client"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
