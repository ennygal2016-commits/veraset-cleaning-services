"use client";

import * as React from "react";
import { toast } from "sonner";

import type { PhotoKind } from "@/lib/staff-offline/apply";
import { compressImage } from "@/lib/staff-offline/compress";

import { useStaffApp } from "./provider";

/**
 * Camera capture → compress on the device → queue (blob in IndexedDB). Returns a hidden file input
 * and a `take(kind, taskId?)` opener. Works offline; upload happens on sync.
 */
export function usePhotoCapture(
  jobId: string,
  onQueued?: (opId: string, kind: PhotoKind, preview: string) => void,
) {
  const { enqueue } = useStaffApp();
  const ref = React.useRef<HTMLInputElement>(null);
  const target = React.useRef<{ kind: PhotoKind; taskId?: string }>({ kind: "BEFORE" });
  const [busy, setBusy] = React.useState(false);

  const take = React.useCallback((kind: PhotoKind, taskId?: string) => {
    target.current = { kind, taskId };
    ref.current?.click();
  }, []);

  const onChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 6);
    e.target.value = "";
    if (!files.length) return;
    setBusy(true);
    try {
      for (const f of files) {
        const blob = await compressImage(f);
        const type = blob.type || "image/jpeg";
        const { kind, taskId } = target.current;
        const id = await enqueue(
          "photo",
          jobId,
          { kind, taskId: taskId ?? null, takenAt: new Date().toISOString() },
          { blob, type },
        );
        onQueued?.(id, kind, URL.createObjectURL(blob));
      }
      toast.success(files.length === 1 ? "Photo saved" : `${files.length} photos saved`);
    } catch {
      toast.error("Couldn't save the photo. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const input = React.createElement("input", {
    ref,
    type: "file",
    accept: "image/*",
    capture: "environment",
    multiple: true,
    className: "sr-only",
    tabIndex: -1,
    "aria-hidden": true,
    onChange,
    "data-testid": "photo-input",
  });
  return { take, input, busy };
}
