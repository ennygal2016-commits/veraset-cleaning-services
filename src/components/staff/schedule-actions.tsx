"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Hand } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { acknowledgeAction, claimShiftAction } from "@/server/actions/schedule";

export function AcknowledgeButton({
  assignmentId,
  all = false,
  label,
}: {
  assignmentId?: string;
  all?: boolean;
  label?: string;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      size={all ? "md" : "sm"}
      className={all ? "w-full" : ""}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await acknowledgeAction(all ? undefined : assignmentId);
          if (!r.ok) return void toast.error(r.error);
          toast.success(
            all
              ? `Acknowledged ${r.acknowledged} change${r.acknowledged === 1 ? "" : "s"}`
              : "Acknowledged",
          );
          router.refresh();
        })
      }
    >
      <Check aria-hidden /> {label ?? "Acknowledge"}
    </Button>
  );
}

export function ClaimButton({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await claimShiftAction(jobId);
          if (!r.ok) return void toast.error(r.error);
          toast.success(
            r.status === "APPROVED"
              ? "It's yours — added to your schedule"
              : "Claimed — waiting for the office to approve",
          );
          router.refresh();
        })
      }
    >
      <Hand aria-hidden /> Claim
    </Button>
  );
}
