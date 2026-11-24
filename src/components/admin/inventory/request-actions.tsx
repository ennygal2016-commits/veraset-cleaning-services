"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { FormDialog } from "@/components/admin/support/ticket-actions";
import { Button } from "@/components/ui/button";
import { decideRequestAction, issueRequestAction } from "@/server/actions/inventory";

import { nativeSelectClass as sel } from "../leads/native-select";

type Line = {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  approvedQuantity: number | null;
  shelf: Record<string, number>;
};

/** Pending: approve (optionally fewer) / deny with a reason. Approved: issue from a location. */
export function RequestActions({
  request,
  locations,
}: {
  request: { id: string; number: number; status: string; lines: Line[] };
  locations: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [from, setFrom] = React.useState(locations[0]?.id ?? "");
  const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
  if (request.status === "PENDING") {
    return (
      <div className="flex flex-wrap gap-2">
        <FormDialog
          trigger={<Button size="sm">Approve</Button>}
          title={`Approve SR-${request.number}`}
          description="Lower a quantity to approve fewer; 0 leaves the item out."
          submitLabel="Approve"
          submit={(fd) =>
            decideRequestAction({
              requestId: request.id,
              approve: true,
              note: String(fd.get("note") ?? "") || undefined,
              quantities: Object.fromEntries(
                request.lines.map((l) => [l.id, Number(fd.get(`q-${l.id}`) ?? l.quantity)]),
              ),
            })
          }
        >
          {request.lines.map((l) => (
            <label key={l.id} className={field}>
              {l.name} ({l.unit}) · asked {l.quantity}
              <input
                name={`q-${l.id}`}
                type="number"
                min={0}
                max={l.quantity}
                defaultValue={l.quantity}
                className={sel}
              />
            </label>
          ))}
          <label className={field}>
            Note to the cleaner (optional)
            <input name="note" maxLength={300} className={sel} />
          </label>
        </FormDialog>
        <FormDialog
          trigger={
            <Button size="sm" variant="ghost" className="text-coral">
              Deny
            </Button>
          }
          title={`Deny SR-${request.number}`}
          description="The cleaner sees the reason in the app."
          submitLabel="Deny request"
          submit={(fd) =>
            decideRequestAction({
              requestId: request.id,
              approve: false,
              note: String(fd.get("note") ?? ""),
            })
          }
        >
          <label className={field}>
            Reason
            <input name="note" required minLength={3} maxLength={300} className={sel} />
          </label>
        </FormDialog>
      </div>
    );
  }
  if (request.status !== "APPROVED") return null;
  const short = request.lines.filter(
    (l) =>
      (l.shelf[from] ?? 0) < (l.approvedQuantity ?? l.quantity) &&
      (l.approvedQuantity ?? l.quantity) > 0,
  );
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className={field}>
        Issue from
        <select className={`${sel} w-48`} value={from} onChange={(e) => setFrom(e.target.value)}>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <Button
        size="sm"
        disabled={pending || !from}
        onClick={() =>
          start(async () => {
            const r = await issueRequestAction(request.id, from);
            if (!r.ok) return void toast.error(r.error);
            toast.success(r.message ?? "Issued");
            router.refresh();
          })
        }
      >
        {pending ? "Issuing…" : "Issue"}
      </Button>
      {short.length > 0 && (
        <p className="w-full text-sm text-coral">
          Not enough there:{" "}
          {short.map((l) => `${l.name} (${l.shelf[from] ?? 0} on hand)`).join(", ")}
        </p>
      )}
    </div>
  );
}
