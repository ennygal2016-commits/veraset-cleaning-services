"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { createAnnouncementAction, deleteAnnouncementAction } from "@/server/actions/staff-app";

const field = "min-h-11 rounded-input border border-line-strong bg-surface px-3 text-[15px]";
const label = "flex flex-col gap-1 text-sm font-semibold text-ink-2";

export function AnnouncementForm() {
  const router = useRouter();
  const [v, setV] = React.useState({
    title: "",
    body: "",
    audience: "ALL_STAFF" as "ALL_STAFF" | "TEAM_LEADS",
    pinned: false,
    expiresAt: "",
  });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [pending, start] = React.useTransition();
  return (
    <form
      aria-labelledby="new-ann-h"
      className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-5 shadow-card"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const { expiresAt, ...rest } = v;
          const r = await createAnnouncementAction({ ...rest, expiresOn: expiresAt || null });
          if (!r.ok) {
            setErrors(r.fieldErrors ?? {});
            return void toast.error(r.error);
          }
          setErrors({});
          setV({ title: "", body: "", audience: "ALL_STAFF", pinned: false, expiresAt: "" });
          toast.success(
            r.pushed ? `Posted · sent to ${r.pushed} device${r.pushed === 1 ? "" : "s"}` : "Posted",
          );
          router.refresh();
        });
      }}
    >
      <h2 id="new-ann-h" className="font-display text-lg font-bold text-ink">
        New announcement
      </h2>
      <label className={label}>
        Title
        <input
          className={field}
          maxLength={120}
          value={v.title}
          onChange={(e) => setV({ ...v, title: e.target.value })}
          aria-invalid={Boolean(errors.title)}
        />
        {errors.title && <span className="text-coral">{errors.title}</span>}
      </label>
      <label className={label}>
        Message
        <textarea
          className={`${field} min-h-28 py-2`}
          maxLength={2000}
          value={v.body}
          onChange={(e) => setV({ ...v, body: e.target.value })}
          aria-invalid={Boolean(errors.body)}
        />
        {errors.body && <span className="text-coral">{errors.body}</span>}
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Audience
          <select
            className={field}
            value={v.audience}
            onChange={(e) => setV({ ...v, audience: e.target.value as "ALL_STAFF" })}
          >
            <option value="ALL_STAFF">All staff</option>
            <option value="TEAM_LEADS">Team leads</option>
          </select>
        </label>
        <label className={label}>
          Show until (optional)
          <input
            type="date"
            className={field}
            value={v.expiresAt}
            onChange={(e) => setV({ ...v, expiresAt: e.target.value })}
          />
        </label>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-[15px] font-semibold text-ink">
        <input
          type="checkbox"
          className="size-5 accent-green"
          checked={v.pinned}
          onChange={(e) => setV({ ...v, pinned: e.target.checked })}
        />{" "}
        Pin to the top
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? "Posting…" : "Post announcement"}
      </Button>
    </form>
  );
}

export function DeleteAnnouncement({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          if (!window.confirm("Remove this announcement from the staff app?")) return;
          const r = await deleteAnnouncementAction(id);
          if (!r.ok) return void toast.error(r.error);
          router.refresh();
        })
      }
    >
      Remove
    </Button>
  );
}
