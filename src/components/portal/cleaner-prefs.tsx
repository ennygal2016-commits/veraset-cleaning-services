"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { cleanerPreferenceAction } from "@/server/actions/portal-account";

type Kind = "PREFERRED" | "BLOCKED" | null;
const OPTIONS: [Kind, string][] = [
  ["PREFERRED", "Preferred"],
  [null, "No preference"],
  ["BLOCKED", "Don't send"],
];

/** Preferred / blocked cleaners — only people who've cleaned here before. */
export function CleanerPrefs({
  propertyId,
  people,
}: {
  propertyId: string;
  people: { id: string; name: string; kind: Kind }[];
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  if (!people.length)
    return (
      <p className="text-ink-2">
        After your first clean you can mark cleaners as preferred or ask us not to send someone.
      </p>
    );
  const set = (staffId: string, kind: Kind) =>
    start(async () => {
      const r = await cleanerPreferenceAction(propertyId, staffId, kind);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success("Preference saved.");
      router.refresh();
    });
  return (
    <ul className="flex flex-col gap-3">
      {people.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-semibold text-ink">{p.name}</span>
          <div
            role="radiogroup"
            aria-label={`Preference for ${p.name}`}
            className="flex gap-1 rounded-pill border border-line p-1"
          >
            {OPTIONS.map(([kind, label]) => (
              <button
                key={label}
                type="button"
                role="radio"
                aria-checked={p.kind === kind}
                disabled={pending}
                onClick={() => set(p.id, kind)}
                className={cn(
                  "min-h-11 cursor-pointer rounded-pill px-3 text-sm font-semibold",
                  p.kind === kind
                    ? kind === "BLOCKED"
                      ? "bg-coral-tint text-coral"
                      : kind
                        ? "bg-green-tint text-green-dark"
                        : "bg-neutral-tint text-ink"
                    : "text-ink-2",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}
