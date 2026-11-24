"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Heart, Plus, Ban, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { setPreferenceAction } from "@/server/actions/clients";

import { nativeSelectClass as sel } from "../leads/native-select";
import { Card } from "./card";

type Pref = {
  id: string;
  kind: "PREFERRED" | "BLOCKED";
  reason: string | null;
  staff: { firstName: string; lastName: string; preferredName: string | null };
  property: { label: string | null; line1: string } | null;
};

/** Preferred and do-not-send cleaners, with an inline add form. */
export function PreferencesCard({
  clientId,
  prefs,
  staff,
  properties,
  canEdit,
}: {
  clientId: string;
  prefs: Pref[];
  staff: { id: string; name: string }[];
  properties: { id: string; label: string }[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [adding, setAdding] = React.useState(false);
  const [v, setV] = React.useState({
    staffId: "",
    kind: "PREFERRED" as "PREFERRED" | "BLOCKED",
    propertyId: "",
    reason: "",
  });
  const [pending, start] = React.useTransition();
  const run = (input: Parameters<typeof setPreferenceAction>[1], ok: string) =>
    start(async () => {
      const r = await setPreferenceAction(clientId, input);
      if (!r.ok) return void toast.error(r.error);
      toast.success(ok);
      setAdding(false);
      setV({ staffId: "", kind: "PREFERRED", propertyId: "", reason: "" });
      router.refresh();
    });
  const list = (kind: "PREFERRED" | "BLOCKED") => prefs.filter((p) => p.kind === kind);
  return (
    <Card
      title="Cleaner preferences"
      action={
        canEdit && !adding ? (
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> Add
          </Button>
        ) : undefined
      }
    >
      {(["PREFERRED", "BLOCKED"] as const).map((kind) => (
        <div key={kind} className="mb-3">
          <h3 className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-ink">
            {kind === "PREFERRED" ? (
              <Heart aria-hidden className="size-4 text-green" />
            ) : (
              <Ban aria-hidden className="size-4 text-coral" />
            )}
            {kind === "PREFERRED" ? "Preferred" : "Do not send"}
          </h3>
          <ul className="flex flex-col gap-1">
            {list(kind).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 text-[15px]">
                <span>
                  {p.staff.preferredName ?? p.staff.firstName} {p.staff.lastName}
                  {p.property ? (
                    <span className="text-ink-muted">
                      {" "}
                      · {p.property.label ?? p.property.line1}
                    </span>
                  ) : null}
                  {p.reason ? <span className="text-ink-muted"> — {p.reason}</span> : null}
                </span>
                {canEdit && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Remove ${p.staff.firstName}`}
                    disabled={pending}
                    onClick={() => run({ remove: p.id }, "Removed")}
                  >
                    <X />
                  </Button>
                )}
              </li>
            ))}
            {!list(kind).length && <li className="text-sm text-ink-muted">None</li>}
          </ul>
        </div>
      ))}
      {adding && (
        <form
          className="grid gap-2 border-t border-line pt-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(v, "Preference saved");
          }}
        >
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Cleaner
            <select
              className={sel}
              value={v.staffId}
              onChange={(e) => setV({ ...v, staffId: e.target.value })}
            >
              <option value="">Choose…</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Preference
            <select
              className={sel}
              value={v.kind}
              onChange={(e) => setV({ ...v, kind: e.target.value as "BLOCKED" })}
            >
              <option value="PREFERRED">Preferred</option>
              <option value="BLOCKED">Do not send</option>
            </select>
          </label>
          {properties.length > 1 && (
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2 sm:col-span-2">
              Applies to
              <select
                className={sel}
                value={v.propertyId}
                onChange={(e) => setV({ ...v, propertyId: e.target.value })}
              >
                <option value="">All properties</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2 sm:col-span-2">
            Reason
            <input
              className={sel}
              value={v.reason}
              onChange={(e) => setV({ ...v, reason: e.target.value })}
              maxLength={300}
            />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" size="sm" disabled={pending || !v.staffId}>
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
