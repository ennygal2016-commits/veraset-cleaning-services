"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

/** Chat composer shared by the cleaner app and the office thread view. */
export function MessageComposer({
  send,
  label = "Message the office",
}: {
  send: (body: string) => Promise<{ ok: boolean; error?: string }>;
  label?: string;
}) {
  const router = useRouter();
  const [body, setBody] = React.useState("");
  const [pending, start] = React.useTransition();
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!body.trim()) return;
        start(async () => {
          const r = await send(body).catch(() => ({
            ok: false,
            error: "You're offline — try again when you have signal.",
          }));
          if (!r.ok) return void toast.error(r.error ?? "Couldn't send.");
          setBody("");
          router.refresh();
        });
      }}
    >
      <label className="sr-only" htmlFor="msg-body">
        {label}
      </label>
      <textarea
        id="msg-body"
        rows={2}
        maxLength={2000}
        placeholder={label}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        className="min-h-12 flex-1 resize-none rounded-input border border-line-strong bg-surface px-3 py-2 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green"
      />
      <Button type="submit" size="icon" aria-label="Send" disabled={pending || !body.trim()}>
        <Send aria-hidden />
      </Button>
    </form>
  );
}
