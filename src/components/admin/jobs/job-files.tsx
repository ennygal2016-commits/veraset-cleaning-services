"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { deleteJobFileAction, uploadJobFileAction } from "@/server/actions/schedule";

export function JobFiles({
  jobId,
  files,
  canEdit,
}: {
  jobId: string;
  files: { id: string; name: string; sizeBytes: number }[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [pending, start] = React.useTransition();
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col divide-y divide-line">
        {files.map((f) => (
          <li key={f.id} className="flex items-center justify-between gap-2 py-1.5">
            <a
              href={`/admin/jobs/${jobId}/files/${f.id}`}
              className="inline-flex min-h-11 min-w-0 items-center gap-2 text-[15px] font-semibold text-green underline"
            >
              <Download aria-hidden className="size-4 shrink-0" />
              <span className="truncate">{f.name}</span>
            </a>
            {canEdit && (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Delete ${f.name}`}
                disabled={pending}
                onClick={() =>
                  window.confirm(`Delete ${f.name}?`) &&
                  start(async () => {
                    const r = await deleteJobFileAction(jobId, f.id);
                    if (!r.ok) return void toast.error(r.error);
                    router.refresh();
                  })
                }
              >
                <Trash2 />
              </Button>
            )}
          </li>
        ))}
        {!files.length && <li className="py-1 text-sm text-ink-muted">No attachments.</li>}
      </ul>
      {canEdit && (
        <>
          <input
            ref={input}
            type="file"
            className="sr-only"
            id="job-file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.docx,.xlsx"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const fd = new FormData();
              fd.set("file", f);
              start(async () => {
                const r = await uploadJobFileAction(jobId, fd);
                if (input.current) input.current.value = "";
                if (!r.ok) return void toast.error(r.error);
                toast.success(`Attached ${f.name}`);
                router.refresh();
              });
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            disabled={pending}
            onClick={() => input.current?.click()}
          >
            <Upload aria-hidden /> {pending ? "Uploading…" : "Attach file"}
          </Button>
        </>
      )}
    </div>
  );
}
