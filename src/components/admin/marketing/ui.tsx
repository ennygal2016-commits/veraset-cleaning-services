/** Small shared pieces for the Marketing admin screens (server + client safe). */
import Link from "next/link";

import { cn } from "@/lib/utils";

export const inputClass =
  "min-h-11 w-full rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-green disabled:opacity-60";
export const textareaClass = `${inputClass} py-2 leading-relaxed`;
export const labelClass = "flex flex-col gap-1.5 text-sm font-semibold text-ink-2";
export const primaryBtn =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-pill bg-green px-5 text-[15px] font-semibold text-white hover:bg-green-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green disabled:opacity-60";
export const secondaryBtn =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-pill border border-line-strong bg-surface px-5 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green disabled:opacity-60";
export const dangerBtn =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-pill border border-coral/40 bg-surface px-5 text-[15px] font-semibold text-coral hover:bg-coral-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green disabled:opacity-60";

export const chipClass = (active: boolean, alert = false) =>
  cn(
    "inline-flex min-h-11 items-center gap-2 rounded-pill border px-4 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
    active
      ? "border-ink bg-ink text-on-ink"
      : alert
        ? "border-coral bg-coral-tint text-coral"
        : "border-line-strong bg-surface text-ink hover:border-ink",
  );

export function FilterChips({
  label,
  items,
  current,
}: {
  label: string;
  items: { key: string; label: string; href: string; count?: number; alert?: boolean }[];
  current: string;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {items.map((i) => (
        <Link
          key={i.key}
          href={i.href}
          aria-current={current === i.key ? "page" : undefined}
          className={chipClass(current === i.key, Boolean(i.alert))}
        >
          {i.label}
          {i.count !== undefined && <span className="tabular-nums">{i.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

export function TableShell({
  caption,
  head,
  children,
  minWidth = 720,
  empty,
}: {
  caption: string;
  head: string[];
  children: React.ReactNode;
  minWidth?: number;
  empty?: string | null;
}) {
  return (
    <div className="overflow-x-auto rounded-card-admin border border-line bg-surface">
      <table className="w-full text-[15px]" style={{ minWidth }}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line bg-admin-ground text-left text-sm text-ink-2">
            {head.map((h) => (
              <th key={h} scope="col" className="px-4 py-3 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children}
          {empty && (
            <tr>
              <td colSpan={head.length} className="px-4 py-8 text-center text-ink-2">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export const td = "px-4 py-3 align-top";
export const fmtDate = (d: Date | string | null | undefined) =>
  d
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Toronto",
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(new Date(d))
    : "—";
export const fmtDateTime = (d: Date | string | null | undefined) =>
  d
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Toronto",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(d))
    : "—";
