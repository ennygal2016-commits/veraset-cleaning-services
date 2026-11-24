"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ListChecks } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { customiseChecklistAction, resetChecklistAction } from "@/server/actions/support";

/** Property override: copy the checklist for this home and edit it, or go back to the service default. */
export function PropertyChecklist({
  propertyId,
  templateId,
  own,
}: {
  propertyId: string;
  templateId: string | null;
  own: boolean;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  if (own && templateId) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={`/admin/quality/checklists/${templateId}`}
          className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
        >
          <ListChecks aria-hidden className="size-4" /> Edit this property&apos;s checklist
        </Link>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await resetChecklistAction(propertyId);
              if (!r.ok) return void toast.error(r.error);
              toast.success(r.message ?? "Reset");
              router.refresh();
            })
          }
        >
          Use the service checklist
        </Button>
      </div>
    );
  }
  return (
    <Button
      size="sm"
      variant="secondary"
      className="w-fit"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await customiseChecklistAction(propertyId);
          if (!r.ok) return void toast.error(r.error);
          toast.success(r.message ?? "Created");
          if (r.id) router.push(`/admin/quality/checklists/${r.id}`);
        })
      }
    >
      <ListChecks aria-hidden /> Customise checklist for this property
    </Button>
  );
}
