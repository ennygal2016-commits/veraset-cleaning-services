"use client";

import { CircleCheck, Info, Loader2, OctagonX, TriangleAlert } from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

/** App-wide toaster (mounted once in app/layout.tsx). Trigger with `toast()` from "sonner". */
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
      position="bottom-right"
      closeButton
      icons={{
        success: <CircleCheck className="size-5 text-green" />,
        info: <Info className="size-5 text-blue" />,
        warning: <TriangleAlert className="size-5 text-sun-ink" />,
        error: <OctagonX className="size-5 text-coral" />,
        loading: <Loader2 className="size-5 animate-spin text-ink-muted" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "!rounded-card-admin !border-line !bg-surface !text-ink !shadow-raised !font-sans !gap-3 !p-4",
          title: "!text-[15px] !font-semibold",
          description: "!text-sm !text-ink-2",
          actionButton: "!rounded-pill !bg-green !text-white !font-semibold !min-h-9 !px-4",
          cancelButton: "!rounded-pill !bg-neutral-tint !text-ink !font-semibold !min-h-9 !px-4",
          closeButton: "!bg-surface !border-line !text-ink-2",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
