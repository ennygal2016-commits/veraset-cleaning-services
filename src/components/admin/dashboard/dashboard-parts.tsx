import Link from "next/link";
import {
  AlertTriangle,
  ChevronRight,
  Clock,
  FileWarning,
  Headset,
  KeyRound,
  PackageMinus,
  PhoneMissed,
  UserX,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import type { AttentionItem } from "@/server/services/dashboard";

export function Panel({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const id = `panel-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section
      aria-labelledby={id}
      className={cn("rounded-card-admin border border-line bg-surface p-5 shadow-card", className)}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id={id} className="font-display text-lg font-bold text-ink">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const RANGES = [
  ["today", "Today"],
  ["week", "Week"],
  ["month", "Month"],
] as const;

export function RangeToggle({ range }: { range: string }) {
  return (
    <nav aria-label="Period" className="inline-flex rounded-pill border border-line bg-surface p-1">
      {RANGES.map(([k, label]) => (
        <Link
          key={k}
          href={k === "today" ? "/admin" : `/admin?range=${k}`}
          aria-current={range === k ? "page" : undefined}
          scroll={false}
          className={cn(
            "inline-flex min-h-10 items-center rounded-pill px-4 text-sm font-semibold",
            range === k ? "bg-ink text-on-ink" : "text-ink-2 hover:text-ink",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

const ICON: Record<AttentionItem["kind"], LucideIcon> = {
  late: Clock,
  unassigned: UserX,
  overdue: AlertTriangle,
  documents: FileWarning,
  stock: PackageMinus,
  keys: KeyRound,
  sla: Headset,
  leadSla: PhoneMissed,
};

export function AttentionList({ items }: { items: AttentionItem[] }) {
  if (!items.length) return <p className="py-4 text-ink-2">Nothing needs attention right now.</p>;
  const sorted = [...items].sort(
    (a, b) => Number(b.severity === "high") - Number(a.severity === "high"),
  );
  return (
    <ul className="flex max-h-[460px] flex-col divide-y divide-line overflow-y-auto">
      {sorted.map((item, i) => {
        const Icon = ICON[item.kind];
        return (
          <li key={`${item.kind}-${i}`}>
            <Link
              href={item.href}
              className="group flex min-h-11 items-start gap-3 py-3 focus-visible:outline-2 focus-visible:outline-green"
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg",
                  item.severity === "high"
                    ? "bg-coral-tint text-coral"
                    : "bg-sun-tint text-sun-ink",
                )}
              >
                <Icon className="size-4" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold text-ink group-hover:underline">{item.title}</span>
                <span className="text-sm text-ink-2">{item.detail}</span>
              </span>
              <ChevronRight aria-hidden className="mt-1.5 size-4 shrink-0 text-ink-muted" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function LeadFunnel({ stages }: { stages: { stage: string; count: number }[] }) {
  const top = Math.max(1, stages[0]?.count ?? 1);
  return (
    <ol className="flex flex-col gap-3">
      {stages.map((s, i) => {
        const prev = i ? stages[i - 1]!.count : null;
        const conv = prev ? Math.round((s.count / prev) * 100) : null;
        return (
          <li key={s.stage}>
            <div className="mb-1 flex justify-between text-sm">
              <span className="font-medium text-ink">{s.stage}</span>
              <span className="text-ink-2 tabular-nums">
                {s.count}
                {conv !== null && <span className="text-ink-muted"> · {conv}%</span>}
              </span>
            </div>
            <div className="h-3 rounded-pill bg-neutral-tint" aria-hidden>
              <div
                className={cn(
                  "h-full rounded-pill",
                  i === stages.length - 1 ? "bg-sun" : "bg-green",
                )}
                style={{ width: `${Math.max(2, (s.count / top) * 100)}%` }}
              />
            </div>
          </li>
        );
      })}
      <li className="text-xs text-ink-muted">
        Leads created in the last 90 days · % = conversion from the previous stage
      </li>
    </ol>
  );
}
