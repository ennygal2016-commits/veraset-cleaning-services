"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { refreshReportsAction } from "@/server/actions/reports";

/** Refreshes the nightly materialised view now and clears cached report results. */
export function RefreshDataButton() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await refreshReportsAction();
          toast.success("Report data refreshed");
          router.refresh();
        })
      }
      className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-green disabled:opacity-60"
    >
      <RefreshCw aria-hidden className={pending ? "size-4 animate-spin" : "size-4"} />{" "}
      {pending ? "Refreshing…" : "Refresh data"}
    </button>
  );
}
