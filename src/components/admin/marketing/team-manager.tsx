"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StatusChip } from "@/components/ui/status-chip";
import type { PublishAction } from "@/lib/marketing/publishing";
import {
  deleteTeamBioAction,
  reorderTeamAction,
  saveTeamBioAction,
} from "@/server/actions/marketing";

import { MediaPicker } from "./media-picker";
import { PublishBar } from "./publish-bar";
import { dangerBtn, inputClass, labelClass, primaryBtn, secondaryBtn, textareaClass } from "./ui";

export type TeamRow = {
  id: string;
  name: string;
  role: string;
  bio: string;
  photoId: string | null;
  status: string;
  publishedAt: string | null;
};

/** "Meet the team" on /about: add, edit, order and publish bios. */
export function TeamManager({ rows, editable }: { rows: TeamRow[]; editable: boolean }) {
  const router = useRouter();
  const [list, setList] = React.useState(rows);
  const [editing, setEditing] = React.useState<TeamRow | "new" | null>(null);
  const [, start] = React.useTransition();
  React.useEffect(() => setList(rows), [rows]);
  const move = (i: number, d: number) => {
    const next = [...list];
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    setList(next);
    start(async () => {
      await reorderTeamAction(next.map((r) => r.id));
      router.refresh();
    });
  };
  const icon =
    "inline-flex size-11 items-center justify-center rounded-input text-ink-2 hover:bg-admin-ground focus-visible:outline-2 focus-visible:outline-green disabled:opacity-40";
  return (
    <div className="flex flex-col gap-4">
      {editable && (
        <button
          type="button"
          className={`${primaryBtn} self-start`}
          onClick={() => setEditing("new")}
        >
          Add a team member
        </button>
      )}
      <ol className="grid gap-3">
        {list.map((t, i) => (
          <li
            key={t.id}
            className="flex items-center gap-4 rounded-card-admin border border-line bg-surface p-4"
          >
            {t.photoId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/media/${t.photoId}`}
                alt=""
                className="size-14 rounded-full object-cover"
              />
            ) : (
              <span
                aria-hidden
                className="flex size-14 items-center justify-center rounded-full bg-green-tint font-display text-xl font-bold text-green-dark"
              >
                {t.name.charAt(0)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-ink">
                {t.name} <span className="font-normal text-ink-2">· {t.role}</span>
              </p>
              <p className="line-clamp-1 text-sm text-ink-2">{t.bio}</p>
            </div>
            <StatusChip kind="content" status={t.status.toLowerCase() as "draft"} />
            {editable && (
              <div className="flex">
                <button
                  type="button"
                  className={icon}
                  aria-label={`Move ${t.name} up`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp className="size-5" aria-hidden />
                </button>
                <button
                  type="button"
                  className={icon}
                  aria-label={`Move ${t.name} down`}
                  disabled={i === list.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown className="size-5" aria-hidden />
                </button>
                <button type="button" className={secondaryBtn} onClick={() => setEditing(t)}>
                  Edit
                </button>
              </div>
            )}
          </li>
        ))}
        {!list.length && (
          <li className="text-ink-2">
            No team bios yet. The /about page hides the section until one is published.
          </li>
        )}
      </ol>
      {editing && (
        <TeamDialog row={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function TeamDialog({ row, onClose }: { row: TeamRow | null; onClose: () => void }) {
  const router = useRouter();
  const [v, setV] = React.useState({
    name: row?.name ?? "",
    role: row?.role ?? "",
    bio: row?.bio ?? "",
    photoId: row?.photoId ?? "",
  });
  const [picking, setPicking] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const save = (action: PublishAction, at?: string) =>
    start(async () => {
      const r = await saveTeamBioAction({ id: row?.id, ...v, action, publishAt: at ?? "" });
      if (!r.ok) return setError(r.error);
      toast.success("Saved");
      onClose();
      router.refresh();
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{row ? `Edit ${row.name}` : "New team member"}</DialogTitle>
          <DialogDescription>
            Shown on the About page. Use first names only if the person prefers.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <label className={labelClass}>
            Name
            <input
              className={inputClass}
              value={v.name}
              onChange={(e) => setV({ ...v, name: e.target.value })}
              maxLength={80}
            />
          </label>
          <label className={labelClass}>
            Role
            <input
              className={inputClass}
              value={v.role}
              onChange={(e) => setV({ ...v, role: e.target.value })}
              maxLength={80}
            />
          </label>
          <label className={labelClass}>
            Bio
            <textarea
              className={textareaClass}
              rows={4}
              value={v.bio}
              onChange={(e) => setV({ ...v, bio: e.target.value })}
              maxLength={800}
            />
          </label>
          <div className="flex items-center gap-3">
            {v.photoId && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/media/${v.photoId}`}
                alt=""
                className="size-16 rounded-full object-cover"
              />
            )}
            <button type="button" className={secondaryBtn} onClick={() => setPicking(true)}>
              {v.photoId ? "Change photo" : "Add photo"}
            </button>
            {v.photoId && (
              <button
                type="button"
                className={secondaryBtn}
                onClick={() => setV({ ...v, photoId: "" })}
              >
                Remove photo
              </button>
            )}
          </div>
          <MediaPicker
            open={picking}
            onOpenChange={setPicking}
            onPick={(m) => (setV((s) => ({ ...s, photoId: m.id })), setPicking(false))}
          />
          {error && (
            <p role="alert" className="text-coral">
              {error}
            </p>
          )}
          <PublishBar
            status={row?.status ?? "DRAFT"}
            publishedAt={row?.publishedAt ?? null}
            pending={pending}
            onSave={save}
          />
          {row && (
            <button
              type="button"
              className={`${dangerBtn} self-start`}
              disabled={pending}
              onClick={() =>
                window.confirm(`Remove ${row.name} from the site?`) &&
                start(async () => (await deleteTeamBioAction(row.id), onClose(), router.refresh()))
              }
            >
              Delete
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
