import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

type EmptyStateProps = {
  icon: LucideIcon;
  title: string;
  description?: string;
  /** Usually one or two <Button>s. */
  action?: React.ReactNode;
  className?: string;
  /** h2 when the empty state sits directly under the page's h1 (headings must not skip levels). */
  headingLevel?: 2 | 3;
};

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  headingLevel = 3,
}: EmptyStateProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-4 rounded-card-admin border border-dashed border-line-strong bg-surface px-6 py-14 text-center",
        className,
      )}
    >
      <span
        className="grid size-14 place-items-center rounded-2xl bg-green-tint text-green"
        aria-hidden
      >
        <Icon className="size-7" />
      </span>
      <div className="flex max-w-sm flex-col gap-1.5">
        <Heading className="font-display text-xl font-bold text-ink">{title}</Heading>
        {description && <p className="text-[15px] leading-relaxed text-ink-2">{description}</p>}
      </div>
      {action && <div className="flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  );
}
