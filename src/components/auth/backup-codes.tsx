"use client";

import { Copy, Download } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

/** Shown once after enrolment / regeneration. Only hashes are stored, so this is the only chance. */
export function BackupCodes({ codes }: { codes: string[] }) {
  const text = `Brightnest backup codes — each works once\n\n${codes.join("\n")}\n`;
  return (
    <div className="flex flex-col gap-4">
      <ol
        aria-label="Backup codes"
        className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-card border border-line bg-surface p-5 font-mono text-lg tracking-wider text-ink"
      >
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2.5">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(text);
            toast.success("Backup codes copied");
          }}
        >
          <Copy /> Copy
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
            const a = Object.assign(document.createElement("a"), {
              href: url,
              download: "brightnest-backup-codes.txt",
            });
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          <Download /> Download
        </Button>
      </div>
    </div>
  );
}
