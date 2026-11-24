"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { deleteRedirectAction, saveRedirectAction } from "@/server/actions/marketing";

import { inputClass, labelClass, primaryBtn, TableShell, td } from "./ui";

export type RedirectRow = {
  id: string;
  fromPath: string;
  toPath: string;
  permanent: boolean;
  hits: number;
  lastHit: string;
  note: string | null;
};

/** 301/302 redirects for old URLs. Loops and chains are refused; app paths can't be redirected. */
export function RedirectManager({ rows, editable }: { rows: RedirectRow[]; editable: boolean }) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const add = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    start(async () => {
      const r = await saveRedirectAction({
        from: String(fd.get("from")),
        to: String(fd.get("to")),
        permanent: fd.get("type") !== "302",
        note: String(fd.get("note") ?? ""),
      });
      if (!r.ok) return setError(r.error);
      setError(null);
      toast.success("Redirect added — live within 15 seconds");
      form.reset();
      router.refresh();
    });
  };
  return (
    <div className="flex flex-col gap-5">
      {editable && (
        <form
          onSubmit={add}
          className="grid gap-3 rounded-card-admin border border-line bg-surface p-5 md:grid-cols-[1fr_1fr_auto_1fr_auto] md:items-end"
          aria-label="Add a redirect"
        >
          <label className={labelClass}>
            Old path
            <input name="from" className={inputClass} placeholder="/old-page" required />
          </label>
          <label className={labelClass}>
            Redirect to
            <input name="to" className={inputClass} placeholder="/new-page or https://…" required />
          </label>
          <label className={labelClass}>
            Type
            <select name="type" className={inputClass} defaultValue="301">
              <option value="301">301 permanent</option>
              <option value="302">302 temporary</option>
            </select>
          </label>
          <label className={labelClass}>
            Note (optional)
            <input name="note" className={inputClass} maxLength={200} />
          </label>
          <button type="submit" className={primaryBtn} disabled={pending}>
            Add redirect
          </button>
          {error && (
            <p role="alert" className="text-coral md:col-span-5">
              {error}
            </p>
          )}
        </form>
      )}
      <TableShell
        caption="Redirects"
        head={["From", "To", "Type", "Hits", ""]}
        empty={rows.length ? null : "No redirects yet."}
      >
        {rows.map((r) => (
          <tr key={r.id} className="border-b border-line last:border-0" data-redirect={r.fromPath}>
            <td className={`${td} font-mono text-sm`}>{r.fromPath}</td>
            <td className={`${td} font-mono text-sm break-all`}>
              {r.toPath}
              {r.note && <span className="block font-sans text-xs text-ink-muted">{r.note}</span>}
            </td>
            <td className={td}>{r.permanent ? "301" : "302"}</td>
            <td className={`${td} text-ink-2 tabular-nums`}>
              {r.hits}
              <span className="block text-xs">{r.lastHit}</span>
            </td>
            <td className={td}>
              {editable && (
                <button
                  type="button"
                  className="min-h-11 rounded-pill px-3 text-sm font-semibold text-coral hover:bg-coral-tint"
                  onClick={() =>
                    window.confirm(`Remove the redirect from ${r.fromPath}?`) &&
                    start(async () => (await deleteRedirectAction(r.id), router.refresh()))
                  }
                >
                  Remove<span className="sr-only"> {r.fromPath}</span>
                </button>
              )}
            </td>
          </tr>
        ))}
      </TableShell>
    </div>
  );
}
