"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  PRIORITY_LABEL,
  TICKET_PRIORITIES,
  TICKET_TYPES,
  TYPE_LABEL,
  type SlaPolicy,
} from "@/lib/support";
import { Button } from "@/components/ui/button";
import { deleteCannedAction, saveCannedAction, saveSlaAction } from "@/server/actions/support";

import { nativeSelectClass as sel } from "../leads/native-select";

const num =
  "min-h-11 w-20 rounded-input border border-line-strong bg-surface px-2 text-right text-[15px] tabular-nums focus-visible:outline-2 focus-visible:outline-green disabled:opacity-60";

/** SLA hours: one default row per priority, then optional per-type overrides (blank = use the default). */
export function SlaEditor({ policy, canManage }: { policy: SlaPolicy; canManage: boolean }) {
  const router = useRouter();
  const [p, setP] = React.useState(policy);
  const [pending, start] = React.useTransition();
  return (
    <form
      aria-label="SLA policy"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveSlaAction(p);
          if (!r.ok) return void toast.error(r.error);
          toast.success(r.message ?? "Saved");
          router.refresh();
        });
      }}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-[15px]">
          <caption className="sr-only">Hours to resolve, by ticket type and priority</caption>
          <thead>
            <tr className="border-b border-line text-left text-sm text-ink-2">
              <th scope="col" className="py-2 font-semibold">
                Type
              </th>
              {TICKET_PRIORITIES.map((pr) => (
                <th key={pr} scope="col" className="py-2 text-right font-semibold">
                  {PRIORITY_LABEL[pr]} (h)
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-line bg-admin-ground">
              <th scope="row" className="py-2 text-left font-semibold">
                All types (default)
              </th>
              {TICKET_PRIORITIES.map((pr) => (
                <td key={pr} className="py-2 text-right">
                  <input
                    aria-label={`Default hours for ${PRIORITY_LABEL[pr]}`}
                    type="number"
                    min={1}
                    max={720}
                    required
                    disabled={!canManage}
                    className={num}
                    value={p.ticketHours[pr]}
                    onChange={(e) =>
                      setP({
                        ...p,
                        ticketHours: { ...p.ticketHours, [pr]: Number(e.target.value) },
                      })
                    }
                  />
                </td>
              ))}
            </tr>
            {TICKET_TYPES.map((t) => (
              <tr key={t} className="border-b border-line last:border-0">
                <th scope="row" className="py-2 text-left font-normal">
                  {TYPE_LABEL[t]}
                </th>
                {TICKET_PRIORITIES.map((pr) => (
                  <td key={pr} className="py-2 text-right">
                    <input
                      aria-label={`${TYPE_LABEL[t]} hours for ${PRIORITY_LABEL[pr]}`}
                      type="number"
                      min={1}
                      max={720}
                      disabled={!canManage}
                      placeholder={String(p.ticketHours[pr])}
                      className={num}
                      value={p.typeHours[t]?.[pr] ?? ""}
                      onChange={(e) =>
                        setP({
                          ...p,
                          typeHours: {
                            ...p.typeHours,
                            [t]: {
                              ...p.typeHours[t],
                              [pr]: e.target.value ? Number(e.target.value) : undefined,
                            },
                          },
                        })
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        “SLA risk” when due within (minutes)
        <input
          type="number"
          min={15}
          max={1440}
          required
          disabled={!canManage}
          className={`${sel} w-40`}
          value={p.atRiskMinutes}
          onChange={(e) => setP({ ...p, atRiskMinutes: Number(e.target.value) })}
        />
      </label>
      {canManage && (
        <Button type="submit" className="w-fit" disabled={pending}>
          {pending ? "Saving…" : "Save SLA policy"}
        </Button>
      )}
    </form>
  );
}

type Canned = { id: string; title: string; body: string };

/** Canned replies for the inbox composer ({{firstName}} is filled in). */
export function CannedReplies({ items, canEdit }: { items: Canned[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const run = (
    fn: () => Promise<{ ok: boolean; message?: string; error?: string }>,
    form?: HTMLFormElement,
  ) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error ?? "Couldn't save");
      toast.success(r.message ?? "Saved");
      form?.reset();
      router.refresh();
    });
  const fields = (c?: Canned) => (
    <>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Title
        <input
          name="title"
          required
          minLength={2}
          maxLength={80}
          defaultValue={c?.title}
          className={sel}
          disabled={!canEdit}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Reply
        <textarea
          name="body"
          required
          minLength={2}
          maxLength={2000}
          rows={3}
          defaultValue={c?.body}
          className={`${sel} py-2`}
          disabled={!canEdit}
        />
      </label>
    </>
  );
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3">
        {items.map((c) => (
          <li key={c.id}>
            <form
              aria-label={`Canned reply ${c.title}`}
              className="flex flex-col gap-2 rounded-xl border border-line p-3"
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                run(() =>
                  saveCannedAction({ id: c.id, title: fd.get("title"), body: fd.get("body") }),
                );
              }}
            >
              {fields(c)}
              {canEdit && (
                <div className="flex gap-2">
                  <Button type="submit" size="sm" variant="secondary" disabled={pending}>
                    Save
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-coral"
                    disabled={pending}
                    onClick={() => run(() => deleteCannedAction(c.id))}
                  >
                    <Trash2 aria-hidden /> Delete
                  </Button>
                </div>
              )}
            </form>
          </li>
        ))}
      </ul>
      {canEdit && (
        <form
          aria-label="New canned reply"
          className="flex flex-col gap-2 rounded-xl border border-dashed border-line-strong p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fd = new FormData(form);
            run(() => saveCannedAction({ title: fd.get("title"), body: fd.get("body") }), form);
          }}
        >
          <p className="text-sm font-semibold text-ink">New canned reply</p>
          {fields()}
          <Button type="submit" size="sm" className="w-fit" disabled={pending}>
            Add reply
          </Button>
        </form>
      )}
    </div>
  );
}
