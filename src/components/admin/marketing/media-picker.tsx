"use client";

import * as React from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { listMediaAction, uploadMediaAction } from "@/server/actions/marketing";

import { inputClass, labelClass, primaryBtn } from "./ui";

export type PickedMedia = {
  id: string;
  src: string;
  alt: string;
  width: number | null;
  height: number | null;
};

/** Choose an image from the media library, or upload one (alt text required for accessibility). */
export function MediaPicker({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onPick: (m: PickedMedia) => void;
}) {
  const [items, setItems] = React.useState<(PickedMedia & { filename: string })[]>([]);
  const [q, setQ] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  const load = React.useCallback(
    (query = "") => start(async () => setItems(await listMediaAction(query))),
    [],
  );
  React.useEffect(() => {
    if (open) load();
  }, [open, load]);

  const upload = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (!String(fd.get("alt") ?? "").trim())
      return setError("Describe the image (alt text) for people using screen readers.");
    setError(null);
    start(async () => {
      const r = await uploadMediaAction(fd);
      if (!r.ok) return setError(r.error);
      onPick(r.asset);
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Insert an image</DialogTitle>
          <DialogDescription>
            Pick from the media library or upload a JPG, PNG or WebP (up to 5 MB).
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={upload}
          className="grid gap-3 rounded-card-admin border border-line p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        >
          <label className={labelClass}>
            Image file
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
            <input
              name="alt"
              className={inputClass}
              maxLength={300}
              placeholder="e.g. Clean kitchen counter"
            />
          </label>
          <button type="submit" className={primaryBtn} disabled={pending}>
            Upload
          </button>
        </form>
        {error && (
          <p role="alert" className="text-coral">
            {error}
          </p>
        )}
        <label className={labelClass}>
          Search the library
          <input
            className={inputClass}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), load(q))}
          />
        </label>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-busy={pending}>
          {items.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => onPick(m)}
                className="flex w-full flex-col gap-1 rounded-card-admin border border-line p-2 text-left hover:border-green focus-visible:outline-2 focus-visible:outline-green"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={m.src}
                  alt=""
                  className="aspect-[4/3] w-full rounded-lg bg-admin-ground object-cover"
                  loading="lazy"
                />
                <span className="truncate text-xs text-ink-2">{m.alt || m.filename}</span>
                <span className="sr-only">Insert {m.alt || m.filename}</span>
              </button>
            </li>
          ))}
          {!items.length && !pending && (
            <li className="col-span-full py-6 text-center text-ink-2">
              No images yet. Upload one above.
            </li>
          )}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
