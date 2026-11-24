"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, Pin, PinOff, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  addNoteAction,
  deleteFileAction,
  updateNoteAction,
  uploadFileAction,
} from "@/server/actions/clients";

import { Card } from "./card";

type Note = { id: string; body: string; pinned: boolean; author: string | null; at: string };
type File = { id: string; name: string; sizeBytes: number; contentType: string; at: string };
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
const size = (b: number) =>
  b < 1024 * 1024
    ? `${Math.max(1, Math.round(b / 1024))} KB`
    : `${(b / 1024 / 1024).toFixed(1)} MB`;

export function NotesPanel({
  clientId,
  notes,
  canEdit,
}: {
  clientId: string;
  notes: Note[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = React.useState("");
  const [pending, start] = React.useTransition();
  const run = (
    fn: () => Promise<{ ok: boolean; error?: string }>,
    ok: string,
    after?: () => void,
  ) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error ?? "Something went wrong.");
      toast.success(ok);
      after?.();
      router.refresh();
    });
  return (
    <Card title="Notes">
      {canEdit && (
        <form
          className="mb-4 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => addNoteAction(clientId, body),
              "Note added",
              () => setBody(""),
            );
          }}
        >
          <label htmlFor="new-note" className="text-sm font-semibold text-ink-2">
            Add a note
          </label>
          <Textarea
            id="new-note"
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={4000}
          />
          <Button
            type="submit"
            size="sm"
            className="self-start"
            disabled={pending || body.trim().length < 2}
          >
            Add note
          </Button>
        </form>
      )}
      <ul className="flex flex-col gap-3">
        {notes.map((n) => (
          <li
            key={n.id}
            className={`rounded-xl border p-3 ${n.pinned ? "border-sun bg-sun-tint/50" : "border-line"}`}
          >
            <p className="text-[15px] whitespace-pre-line text-ink">{n.body}</p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="text-xs text-ink-muted">
                {n.pinned ? "Pinned · " : ""}
                {n.author ?? "Office"} · {when(n.at)}
              </p>
              {canEdit && (
                <div className="flex">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={n.pinned ? "Unpin note" : "Pin note"}
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => updateNoteAction(clientId, n.id, { pinned: !n.pinned }),
                        n.pinned ? "Unpinned" : "Pinned",
                      )
                    }
                  >
                    {n.pinned ? <PinOff /> : <Pin />}
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Delete note"
                    disabled={pending}
                    onClick={() =>
                      window.confirm("Delete this note?") &&
                      run(() => updateNoteAction(clientId, n.id, { delete: true }), "Note deleted")
                    }
                  >
                    <Trash2 />
                  </Button>
                </div>
              )}
            </div>
          </li>
        ))}
        {!notes.length && <li className="text-ink-2">No notes yet.</li>}
      </ul>
    </Card>
  );
}

export function FilesPanel({
  clientId,
  files,
  canEdit,
}: {
  clientId: string;
  files: File[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [pending, start] = React.useTransition();
  return (
    <Card
      title="Files"
      action={
        canEdit ? (
          <>
            <input
              ref={input}
              id="client-file"
              type="file"
              className="sr-only"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.docx,.xlsx"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const fd = new FormData();
                fd.set("file", f);
                start(async () => {
                  const r = await uploadFileAction(clientId, fd);
                  if (input.current) input.current.value = "";
                  if (!r.ok) return void toast.error(r.error);
                  toast.success(`Uploaded ${f.name}`);
                  router.refresh();
                });
              }}
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => input.current?.click()}
            >
              <Upload aria-hidden /> {pending ? "Uploading…" : "Upload file"}
            </Button>
          </>
        ) : undefined
      }
    >
      <p className="mb-3 text-sm text-ink-muted">
        PDF, images, CSV, Word or Excel, up to 10 MB. Stored privately; links expire after 5
        minutes.
      </p>
      <ul className="flex flex-col divide-y divide-line">
        {files.map((f) => (
          <li key={f.id} className="flex items-center justify-between gap-2 py-2">
            <a
              href={`/admin/clients/${clientId}/files/${f.id}`}
              className="inline-flex min-h-11 min-w-0 items-center gap-2 text-[15px] font-semibold text-green underline"
            >
              <Download aria-hidden className="size-4 shrink-0" />{" "}
              <span className="truncate">{f.name}</span>
            </a>
            <span className="flex shrink-0 items-center gap-2 text-xs text-ink-muted">
              {size(f.sizeBytes)} · {when(f.at)}
              {canEdit && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Delete ${f.name}`}
                  disabled={pending}
                  onClick={() =>
                    window.confirm(`Delete ${f.name}?`) &&
                    start(async () => {
                      const r = await deleteFileAction(clientId, f.id);
                      if (!r.ok) return void toast.error(r.error);
                      toast.success("File deleted");
                      router.refresh();
                    })
                  }
                >
                  <Trash2 />
                </Button>
              )}
            </span>
          </li>
        ))}
        {!files.length && <li className="py-2 text-ink-2">No files yet.</li>}
      </ul>
    </Card>
  );
}
