"use client";

import * as React from "react";
import { MapPin } from "lucide-react";

import { setLocationAction } from "@/server/actions/portal-bookings";

/** Multi-location accounts: narrow every portal page to one location (or all). */
export function LocationSwitcher({
  locations,
  active,
}: {
  locations: { id: string; label: string }[];
  active: string | null;
}) {
  const [pending, start] = React.useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3 text-[15px]">
      <MapPin aria-hidden className="size-4 text-green" />
      <label htmlFor="location-switcher" className="font-semibold text-ink">
        Location
      </label>
      <select
        id="location-switcher"
        value={active ?? ""}
        disabled={pending}
        onChange={(e) => start(() => setLocationAction(e.target.value || null))}
        className="min-h-11 cursor-pointer rounded-input border border-line-strong bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-green"
      >
        <option value="">All locations ({locations.length})</option>
        {locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </select>
      {pending && (
        <span className="text-sm text-ink-muted" role="status">
          Switching…
        </span>
      )}
    </div>
  );
}
