"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { updateIncidentAction } from "@/server/actions/support";

import { nativeSelectClass as sel } from "../leads/native-select";

type Values = {
  status: string;
  claimStatus: string;
  insurer: string;
  insuranceClaimNumber: string;
  estimatedCost: string;
  settledCost: string;
  resolution: string;
};
const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
const STATUSES = [
  ["OPEN", "Open"],
  ["INVESTIGATING", "Investigating"],
  ["CLAIM_FILED", "Claim filed"],
  ["RESOLVED", "Resolved"],
];
const CLAIMS = [
  ["NOT_FILED", "Not filed"],
  ["FILED", "Filed"],
  ["APPROVED", "Approved"],
  ["DENIED", "Denied"],
  ["PAID", "Paid out"],
];

/** Status, insurance claim, costs, resolution and more photos. */
export function IncidentForm({ id, values }: { id: string; values: Values }) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <form
      aria-label="Update incident"
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const r = await updateIncidentAction(id, fd);
          if (!r.ok) return setError(r.error);
          setError(null);
          toast.success(r.message ?? "Saved");
          router.refresh();
        });
      }}
    >
      <label className={field}>
        Status
        <select name="status" defaultValue={values.status} className={sel}>
          {STATUSES.map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        Insurance claim
        <select name="claimStatus" defaultValue={values.claimStatus} className={sel}>
          {CLAIMS.map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        Insurer
        <input name="insurer" defaultValue={values.insurer} maxLength={120} className={sel} />
      </label>
      <label className={field}>
        Claim number
        <input
          name="insuranceClaimNumber"
          defaultValue={values.insuranceClaimNumber}
          maxLength={60}
          className={sel}
        />
      </label>
      <label className={field}>
        Estimated cost (CAD)
        <input
          name="estimatedCost"
          inputMode="decimal"
          defaultValue={values.estimatedCost}
          className={sel}
        />
      </label>
      <label className={field}>
        Settled cost (CAD)
        <input
          name="settledCost"
          inputMode="decimal"
          defaultValue={values.settledCost}
          className={sel}
        />
      </label>
      <label className={`${field} sm:col-span-2`}>
        Resolution
        <textarea
          name="resolution"
          rows={3}
          defaultValue={values.resolution}
          maxLength={5000}
          className={`${sel} py-2`}
        />
      </label>
      <label className={`${field} sm:col-span-2`}>
        Add photos or documents
        <input
          type="file"
          name="photos"
          accept="image/jpeg,image/png,image/webp,image/heic"
          multiple
          className="min-h-11 text-[15px]"
        />
      </label>
      {error && (
        <p role="alert" className="font-medium text-coral sm:col-span-2">
          {error}
        </p>
      )}
      <Button type="submit" className="w-fit" disabled={pending}>
        {pending ? "Saving…" : "Save incident"}
      </Button>
    </form>
  );
}
