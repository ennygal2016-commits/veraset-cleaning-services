"use client";

import * as React from "react";
import { Eye, EyeOff, Lock } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { revealAccessAction } from "@/server/actions/clients";

type Revealed = { accessCode: string | null; alarmCode: string | null; accessNotes: string | null };

/**
 * Masked access details. "Reveal (logged)" decrypts on the server (property.access.reveal), writes a
 * REVEAL audit entry, and shows the values until hidden again — they're never kept in the page.
 */
export function RevealAccess({
  propertyId,
  has,
  canReveal,
}: {
  propertyId: string;
  has: { accessCode: boolean; alarmCode: boolean; accessNotes: boolean };
  canReveal: boolean;
}) {
  const [shown, setShown] = React.useState<Revealed | null>(null);
  const [pending, start] = React.useTransition();
  const any = has.accessCode || has.alarmCode || has.accessNotes;
  if (!any) return <p className="text-sm text-ink-muted">No access codes stored.</p>;
  const row = (label: string, present: boolean, value: string | null | undefined) =>
    present && (
      <div className="flex justify-between gap-3">
        <dt className="text-ink-muted">{label}</dt>
        <dd className="font-mono text-ink" aria-live="polite">
          {shown ? (value ?? "—") : "••••••"}
        </dd>
      </div>
    );
  return (
    <div
      className="flex flex-col gap-2 rounded-xl border border-line bg-admin-ground p-3"
      data-reveal
    >
      <p className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.06em] text-ink-muted uppercase">
        <Lock aria-hidden className="size-3.5" /> Access details (encrypted)
      </p>
      <dl className="flex flex-col gap-1 text-[15px]">
        {row("Door / lockbox code", has.accessCode, shown?.accessCode)}
        {row("Alarm code", has.alarmCode, shown?.alarmCode)}
        {has.accessNotes && (
          <div>
            <dt className="text-ink-muted">Access notes</dt>
            <dd className="whitespace-pre-line text-ink">
              {shown ? (shown.accessNotes ?? "—") : "••••••"}
            </dd>
          </div>
        )}
      </dl>
      {canReveal ? (
        shown ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="self-start"
            onClick={() => setShown(null)}
          >
            <EyeOff aria-hidden /> Hide
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="self-start"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await revealAccessAction(propertyId);
                if (!r.ok) return void toast.error(r.error);
                setShown({
                  accessCode: r.accessCode,
                  alarmCode: r.alarmCode,
                  accessNotes: r.accessNotes,
                });
                toast.message("Access details revealed. This was recorded in the audit log.");
              })
            }
          >
            <Eye aria-hidden /> {pending ? "Revealing…" : "Reveal (logged)"}
          </Button>
        )
      ) : (
        <p className="text-xs text-ink-muted">
          You don&apos;t have permission to reveal access details.
        </p>
      )}
    </div>
  );
}
