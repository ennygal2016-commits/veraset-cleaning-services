import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarGroup, AvatarImage } from "@/components/ui/avatar";

/** White portal card: icon + title row, optional right-aligned action, content. */
export function PortalCard({
  title,
  icon: Icon,
  action,
  children,
  className,
  id,
}: {
  title: string;
  icon?: LucideIcon;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  const headingId = id ?? `card-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section
      aria-labelledby={headingId}
      className={cn("rounded-card border border-line bg-surface p-6", className)}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2
          id={headingId}
          className="flex items-center gap-2 font-display text-lg font-bold text-ink"
        >
          {Icon && <Icon aria-hidden className="size-5 text-green" />}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** "Ana & Rosa" with overlapping photos (signed URLs) or initials. */
export function TeamAvatars({
  team,
  dark = false,
}: {
  team: { name: string; photoUrl: string | null }[];
  dark?: boolean;
}) {
  const names = team.map((t) => t.name);
  const label =
    names.length <= 2 ? names.join(" & ") : `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`;
  return (
    <span className="flex items-center gap-3">
      <AvatarGroup className={dark ? "*:data-[slot=avatar]:ring-ink" : undefined}>
        {team.map((t) => (
          <Avatar key={t.name} size="md">
            {t.photoUrl && <AvatarImage src={t.photoUrl} alt="" />}
            <AvatarFallback>{initials(t.name)}</AvatarFallback>
          </Avatar>
        ))}
      </AvatarGroup>
      <span className="font-semibold">{label}</span>
    </span>
  );
}

export const fmtDate = (d: Date, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", ...o }).format(d);
