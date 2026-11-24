"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  CalendarPlus,
  FileText,
  Loader2,
  Search,
  Sparkles,
  UserPlus,
  UserRound,
  Users,
} from "lucide-react";

import { cn } from "@/lib/utils";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { searchAction } from "@/server/actions/admin";
import type { SearchGroup } from "@/server/services/admin-search";

import { navFor } from "./admin-nav";

const ICONS = {
  clients: Users,
  jobs: BriefcaseBusiness,
  invoices: FileText,
  staff: UserRound,
  leads: Sparkles,
} as const;

/**
 * ⌘K / Ctrl+K global search: clients, jobs, invoices, staff and leads (Postgres full-text +
 * trigram, server-side), plus quick actions and module shortcuts filtered locally.
 */
export function CommandMenu({
  className,
  permissions,
  onNewBooking,
}: {
  className?: string;
  permissions?: readonly string[];
  onNewBooking?: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [groups, setGroups] = React.useState<SearchGroup[]>([]);
  const [loading, setLoading] = React.useState(false);
  const router = useRouter();
  const seq = React.useRef(0);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  React.useEffect(() => {
    const q = query.trim();
    const id = ++seq.current;
    if (q.length < 2) {
      setGroups([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const t = setTimeout(() => {
      searchAction(q)
        .then((g) => id === seq.current && setGroups(g))
        .catch(() => id === seq.current && setGroups([]))
        .finally(() => id === seq.current && setLoading(false));
    }, 180);
    return () => clearTimeout(t);
  }, [query]);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };
  const q = query.trim().toLowerCase();
  const modules = navFor(permissions)
    .flatMap((g) => g.items)
    .filter((i) => !q || i.label.toLowerCase().includes(q));
  const actions = [
    {
      label: "New booking",
      icon: CalendarPlus,
      run: () => {
        if (!onNewBooking) return go("/admin/jobs/new");
        setOpen(false);
        onNewBooking();
      },
    },
    { label: "New client", icon: UserPlus, run: () => go("/admin/clients/new") },
  ].filter((a) => !q || a.label.toLowerCase().includes(q));

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-keyshortcuts="Meta+K Control+K"
        className={cn(
          "flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-pill border border-line bg-admin-ground px-4 text-left text-[15px] text-ink-muted transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
          className,
        )}
      >
        <Search aria-hidden className="size-[18px] shrink-0" />
        <span className="flex-1 truncate">Search clients, jobs, invoices…</span>
        <kbd className="hidden rounded-md border border-line-strong bg-surface px-1.5 py-0.5 font-sans text-xs font-semibold text-ink-2 sm:inline">
          ⌘K
        </kbd>
      </button>
      <CommandDialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) {
            setQuery(""); // each open starts fresh — no stale results from the last search
            setGroups([]);
          }
        }}
        title="Search"
        description="Search clients, jobs, invoices, staff and leads, or jump to a page"
        shouldFilter={false}
      >
        <CommandInput
          placeholder="Name, phone, email, J-1046, INV-2026-…"
          value={query}
          onValueChange={setQuery}
        />
        <CommandList>
          {loading && (
            <div className="flex items-center gap-2 px-4 py-3 text-sm text-ink-muted" role="status">
              <Loader2 aria-hidden className="size-4 animate-spin" /> Searching…
            </div>
          )}
          {!loading &&
            q.length >= 2 &&
            groups.length === 0 &&
            modules.length === 0 &&
            actions.length === 0 && <CommandEmpty>No results for “{query.trim()}”.</CommandEmpty>}
          {groups.map((g) => {
            const Icon = ICONS[g.kind];
            return (
              <CommandGroup key={g.kind} heading={g.label}>
                {g.hits.map((h) => (
                  <CommandItem key={h.id} value={`${g.kind}-${h.id}`} onSelect={() => go(h.href)}>
                    <Icon />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate font-medium text-ink">{h.title}</span>
                      {h.subtitle && (
                        <span className="truncate text-xs text-ink-muted">{h.subtitle}</span>
                      )}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            );
          })}
          {actions.length > 0 && (
            <CommandGroup heading="Quick actions">
              {actions.map(({ label, icon: Icon, run }) => (
                <CommandItem key={label} value={`action-${label}`} onSelect={run}>
                  <Icon /> {label}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {modules.length > 0 && (
            <CommandGroup heading="Go to">
              {modules.map(({ label, href, icon: Icon }) => (
                <CommandItem key={href} value={`nav-${href}`} onSelect={() => go(href)}>
                  <Icon /> {label}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>
    </>
  );
}
