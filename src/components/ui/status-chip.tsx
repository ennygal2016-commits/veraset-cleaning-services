import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { resolveStatus, type StatusKind, type StatusOf, type StatusTone } from "@/lib/status";

const chip = cva(
  "inline-flex w-fit items-center gap-1.5 rounded-pill px-2.5 py-1 text-[13px] font-semibold whitespace-nowrap",
  {
    variants: {
      tone: {
        blue: "bg-blue-tint text-blue",
        sun: "bg-sun-tint text-sun-ink",
        green: "bg-green-tint text-green-dark",
        grey: "bg-neutral-tint text-ink-2",
        coral: "bg-coral-tint text-coral",
        draft: "bg-sun-tint text-sun-ink",
      } satisfies Record<StatusTone, string>,
    },
  },
);

const dot: Record<StatusTone, string> = {
  blue: "bg-blue",
  sun: "bg-sun",
  green: "bg-green",
  grey: "bg-ink-muted",
  coral: "bg-coral",
  draft: "border border-sun-ink bg-transparent",
};

type StatusChipProps<K extends StatusKind> = {
  kind: K;
  status: StatusOf<K> & string;
  /** Override the default label (e.g. "Late · 22 min"). */
  label?: string;
  className?: string;
};

/** Coloured status pill with a leading dot. Colour comes from the status, not the caller. */
export function StatusChip<K extends StatusKind>({
  kind,
  status,
  label,
  className,
}: StatusChipProps<K>) {
  const resolved = resolveStatus(kind, status);
  return (
    <span data-status={status} className={cn(chip({ tone: resolved.tone }), className)}>
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", dot[resolved.tone])} />
      {label ?? resolved.label}
    </span>
  );
}
