"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { MessageSquareText, Reply, Send, StickyNote } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { replyAction } from "@/server/actions/support";

import { nativeSelectClass as sel } from "../leads/native-select";

type Mode = "reply" | "note" | "sms";
type Canned = { id: string; title: string; body: string };

/** Reply / Internal note / SMS composer with canned replies ({{name}} filled in). */
export function Composer({
  ticketId,
  replyTo,
  smsTo,
  smsBlocked,
  canned,
  firstName,
}: {
  ticketId: string;
  replyTo: string | null;
  smsTo: string | null;
  smsBlocked: string | null;
  canned: Canned[];
  firstName: string;
}) {
  const router = useRouter();
  const [mode, setMode] = React.useState<Mode>(
    replyTo ? "reply" : smsTo && !smsBlocked ? "sms" : "note",
  );
  const [body, setBody] = React.useState("");
  const [pending, start] = React.useTransition();
  const tabs: {
    id: Mode;
    label: string;
    icon: typeof Reply;
    hint: string;
    disabled?: string | null;
  }[] = [
    {
      id: "reply",
      label: "Reply",
      icon: Reply,
      hint: replyTo ? `To ${replyTo}` : "No email on this ticket",
      disabled: replyTo ? null : "No email address or chat for this ticket",
    },
    { id: "note", label: "Internal note", icon: StickyNote, hint: "Only the team sees notes" },
    {
      id: "sms",
      label: "SMS",
      icon: MessageSquareText,
      hint: smsTo ? `From the business number to ${smsTo}` : "No mobile number",
      disabled: smsBlocked ?? (smsTo ? null : "No mobile number for this ticket"),
    },
  ];
  const active = tabs.find((t) => t.id === mode)!;
  const limit = mode === "sms" ? 480 : 5000;
  const send = () =>
    start(async () => {
      const r = await replyAction({ ticketId, mode, body });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Sent");
      setBody("");
      router.refresh();
    });
  return (
    <form
      aria-label="Reply to the ticket"
      className={cn(
        "flex flex-col gap-2 rounded-card-admin border p-3",
        mode === "note" ? "border-sun bg-sun-tint" : "border-line bg-surface",
      )}
      onSubmit={(e) => {
        e.preventDefault();
        if (body.trim()) send();
      }}
    >
      <div className="flex flex-wrap items-center gap-1">
        <div role="tablist" aria-label="Message type" className="flex flex-wrap gap-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={mode === t.id}
              aria-disabled={Boolean(t.disabled)}
              title={t.disabled ?? undefined}
              onClick={() => !t.disabled && setMode(t.id)}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-pill px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-green",
                mode === t.id ? "bg-ink text-on-ink" : "text-ink-2 hover:bg-neutral-tint",
                t.disabled && "cursor-not-allowed opacity-50",
              )}
            >
              <t.icon aria-hidden className="size-4" /> {t.label}
            </button>
          ))}
        </div>
        {canned.length > 0 && mode !== "note" && (
          <label className="ml-auto flex items-center gap-2 text-sm font-semibold text-ink-2">
            <span className="sr-only sm:not-sr-only">Canned</span>
            <select
              className={`${sel} w-44`}
              value=""
              onChange={(e) => {
                const c = canned.find((x) => x.id === e.target.value);
                if (c)
                  setBody(
                    (b) =>
                      (b ? `${b}\n\n` : "") +
                      c.body.replace(/\{\{\s*(client\.)?firstName\s*\}\}/g, firstName),
                  );
              }}
            >
              <option value="">Insert a reply…</option>
              {canned.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <label htmlFor={`composer-${ticketId}`} className="sr-only">
        {active.label}
      </label>
      <textarea
        id={`composer-${ticketId}`}
        value={body}
        onChange={(e) => setBody(e.target.value.slice(0, limit))}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && body.trim()) send();
        }}
        rows={4}
        placeholder={
          mode === "note"
            ? "Add a note for the team…"
            : mode === "sms"
              ? "Text message…"
              : "Write your reply…"
        }
        className="w-full resize-y rounded-input border border-line-strong bg-surface p-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-ink-muted">
          {active.hint}
          {mode === "sms" ? ` · ${body.length}/${limit}` : ""}
        </span>
        <Button
          type="submit"
          size="sm"
          variant={mode === "note" ? "sun" : "primary"}
          disabled={pending || !body.trim() || Boolean(active.disabled)}
        >
          <Send aria-hidden />{" "}
          {pending
            ? "Sending…"
            : mode === "note"
              ? "Add note"
              : mode === "sms"
                ? "Send SMS"
                : "Send reply"}
        </Button>
      </div>
    </form>
  );
}
