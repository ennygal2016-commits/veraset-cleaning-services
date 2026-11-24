"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  deleteMediaAction,
  updateMediaAltAction,
  uploadMediaAction,
} from "@/server/actions/marketing";

import { inputClass, labelClass, primaryBtn } from "./ui";

export type MediaRow = {
  id: string;
  filename: string;
  alt: string;
  width: number | null;
  height: number | null;
  sizeKb: number;
};

/** Upload, describe (alt text), copy the URL and delete unused images. */
export function MediaLibrary({ rows, editable }: { rows: MediaRow[]; editable: boolean }) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const upload = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    if (!String(fd.get("alt") ?? "").trim()) return setError("Add alt text describing the image.");
    setError(null);
    start(async () => {
      const r = await uploadMediaAction(fd);
      if (!r.ok) return setError(r.error);
      toast.success("Uploaded");
      form.reset();
      router.refresh();
    });
  };
  return (
    <div className="flex flex-col gap-5">
      {editable && (
        <form
          onSubmit={upload}
          className="grid gap-3 rounded-card-admin border border-line bg-surface p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        >
          <label className={labelClass}>
            Image (JPG, PNG or WebP, up to 5 MB)
            <input
              name="file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            Alt text
            <input name="alt" className={inputClass} maxLength={300} />
          </label>
          <button type="submit" className={primaryBtn} disabled={pending}>
            {pending ? "Uploading…" : "Upload"}
          </button>
          {error && (
            <p role="alert" className="text-coral sm:col-span-3">
              {error}
            </p>
          )}
        </form>
      )}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {rows.map((m) => (
          <li
            key={m.id}
            className="flex flex-col gap-2 rounded-card-admin border border-line bg-surface p-3"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/media/${m.id}`}
              alt={m.alt}
              className="aspect-[4/3] w-full rounded-lg bg-admin-ground object-cover"
              loading="lazy"
            />
            <p className="truncate text-sm font-semibold text-ink" title={m.filename}>
              {m.filename}
            </p>
            <p className="text-xs text-ink-muted">
              {m.width && m.height ? `${m.width}×${m.height} · ` : ""}
              {m.sizeKb} KB
            </p>
            {editable ? (
              <label className={labelClass}>
                Alt text
                <input
                  className={inputClass}
                  defaultValue={m.alt}
                  maxLength={300}
                  onBlur={(e) =>
                    e.target.value !== m.alt &&
                    start(async () => {
                      await updateMediaAltAction(m.id, e.target.value);
                      toast.success("Alt text saved");
                    })
                  }
                />
              </label>
            ) : (
              <p className="text-sm text-ink-2">{m.alt || "No alt text"}</p>
            )}
            <div className="flex gap-1">
              <button
                type="button"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-pill px-3 text-sm font-semibold text-ink-2 hover:bg-admin-ground"
                onClick={() =>
                  navigator.clipboard
                    .writeText(`${window.location.origin}/media/${m.id}`)
                    .then(() => toast.success("Link copied"))
                }
              >
                <Copy className="size-4" aria-hidden /> Copy link
              </button>
              {editable && (
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-pill px-3 text-sm font-semibold text-coral hover:bg-coral-tint"
                  onClick={() =>
                    window.confirm("Delete this image?") &&
                    start(async () => {
                      const r = await deleteMediaAction(m.id);
                      if (!r.ok) return void toast.error(r.error);
                      toast.success("Deleted");
                      router.refresh();
                    })
                  }
                >
                  <Trash2 className="size-4" aria-hidden /> Delete
                  <span className="sr-only"> {m.filename}</span>
                </button>
              )}
            </div>
          </li>
        ))}
        {!rows.length && (
          <li className="col-span-full py-8 text-center text-ink-2">The media library is empty.</li>
        )}
      </ul>
    </div>
  );
}
