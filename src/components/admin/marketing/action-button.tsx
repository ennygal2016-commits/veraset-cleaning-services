"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

type Result = { ok: true } | { ok: false; error: string };

/** One-click server action with an optional confirm or reason prompt (window.prompt keeps it keyboard-friendly). */
export function ActionButton({
  label,
  srLabel,
  run,
  confirm,
  reason,
  success = "Done",
  tone = "default",
}: {
  label: string;
  srLabel?: string;
  run: (reason: string) => Promise<Result | { ok: boolean; error?: string }>;
  confirm?: string;
  reason?: string;
  success?: string;
  tone?: "default" | "primary" | "danger";
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const click = () => {
    let why = "";
    if (reason) {
      const r = window.prompt(reason);
      if (r === null) return;
      why = r;
    } else if (confirm && !window.confirm(confirm)) return;
    start(async () => {
      const r = await run(why);
      if (!r.ok) return void toast.error(("error" in r && r.error) || "That didn't work.");
      toast.success(success);
      router.refresh();
    });
  };
  return (
    <button
      type="button"
      onClick={click}
      disabled={pending}
      className={cn(
        "inline-flex min-h-11 items-center rounded-pill px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-green disabled:opacity-60",
        tone === "primary"
          ? "bg-green px-4 text-white hover:bg-green-dark"
          : tone === "danger"
            ? "text-coral hover:bg-coral-tint"
            : "text-ink hover:bg-admin-ground",
      )}
    >
      {label}
      {srLabel && <span className="sr-only"> {srLabel}</span>}
    </button>
  );
}
