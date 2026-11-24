"use client";

import * as React from "react";

import { StatusChip } from "@/components/ui/status-chip";
import type { PublishAction } from "@/lib/marketing/publishing";

import { inputClass, labelClass, primaryBtn, secondaryBtn } from "./ui";

/** Status + "Save draft" / "Publish" / "Schedule…" for any publishable content. */
export function PublishBar({
  status,
  publishedAt,
  pending,
  onSave,
  liveUrl,
  canArchive = true,
}: {
  status: string;
  publishedAt: string | null;
  pending: boolean;
  onSave: (action: PublishAction, at?: string) => void;
  liveUrl?: string | null;
  canArchive?: boolean;
}) {
  const [scheduling, setScheduling] = React.useState(false);
  const [at, setAt] = React.useState(
    publishedAt && status === "SCHEDULED" ? toLocalInput(publishedAt) : "",
  );
  const live =
    status === "PUBLISHED" ||
    (status === "SCHEDULED" && publishedAt && new Date(publishedAt) <= new Date());
  return (
    <div className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center gap-3">
        <StatusChip kind="content" status={status.toLowerCase() as "draft"} />
        {status === "SCHEDULED" && publishedAt && (
          <span className="text-sm text-ink-2">
            Goes live{" "}
            {new Date(publishedAt).toLocaleString("en-CA", {
              timeZone: "America/Toronto",
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </span>
        )}
        {live && liveUrl && (
          <a
            href={liveUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-semibold text-green underline"
          >
            View live page
          </a>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={secondaryBtn}
          disabled={pending}
          onClick={() => onSave("draft")}
        >
          {status === "PUBLISHED" ? "Unpublish (save as draft)" : "Save draft"}
        </button>
        <button
          type="button"
          className={primaryBtn}
          disabled={pending}
          onClick={() => onSave("publish")}
        >
          {pending ? "Saving…" : status === "PUBLISHED" ? "Update" : "Publish"}
        </button>
        <button
          type="button"
          className={secondaryBtn}
          disabled={pending}
          aria-expanded={scheduling}
          onClick={() => setScheduling((s) => !s)}
        >
          Schedule…
        </button>
        {canArchive && status !== "ARCHIVED" && status !== "DRAFT" && (
          <button
            type="button"
            className={secondaryBtn}
            disabled={pending}
            onClick={() => onSave("archive")}
          >
            Archive
          </button>
        )}
      </div>
      {scheduling && (
        <div className="flex flex-wrap items-end gap-2">
          <label className={labelClass}>
            Publish at (your local time)
            <input
              type="datetime-local"
              className={inputClass}
              value={at}
              onChange={(e) => setAt(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={primaryBtn}
            disabled={pending || !at}
            onClick={() => onSave("schedule", new Date(at).toISOString())}
          >
            Schedule
          </button>
        </div>
      )}
    </div>
  );
}

function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
