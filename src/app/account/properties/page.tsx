import Link from "next/link";
import { Home, PawPrint } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { listProperties } from "@/server/services/portal/properties";
import { requirePortal } from "@/server/services/portal/scope";

export const metadata = { title: "Properties" };

export default async function PropertiesPage() {
  const scope = await requirePortal();
  const properties = await listProperties(scope);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Properties"
        description="Addresses, access instructions and how you like things done."
        actions={
          !scope.restricted && (
            <Button asChild>
              <Link href="/account/properties/new">Add a property</Link>
            </Button>
          )
        }
      />
      {properties.length === 0 ? (
        <EmptyState
          icon={Home}
          title="No properties yet"
          description="Add the places you'd like cleaned."
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {properties.map((p) => (
            <li
              key={p.id}
              className="flex flex-col gap-2 rounded-card border border-line bg-surface p-6"
            >
              <p className="text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase">
                {p.label ?? "Property"}
              </p>
              <Link
                href={`/account/properties/${p.id}`}
                className="font-display text-lg font-bold text-ink hover:underline"
              >
                {[p.line1, p.line2].filter(Boolean).join(", ")}
              </Link>
              <p className="text-ink-2">
                {p.city}, ON {p.postalCode}
              </p>
              <p className="flex items-center gap-3 text-sm text-ink-muted">
                <span className="capitalize">{p.type.toLowerCase()}</span>
                {p.hasPets && (
                  <span className="inline-flex items-center gap-1">
                    <PawPrint aria-hidden className="size-4" /> Pets
                  </span>
                )}
                {!p.zoneId && (
                  <span className="font-semibold text-coral">Outside our service area</span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
